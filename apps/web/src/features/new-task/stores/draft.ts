import { create } from "zustand";

import { readDraft, writeDraft } from "~/features/new-task/lib/draft-storage";
import type { Space } from "~/lib/in-space";

type DraftActions = {
  change: (space: Space, text: string) => void;
  clear: (space: Space) => void;
  restore: (space: Space, text: string) => void;
};

type DraftState = {
  texts: Readonly<Record<string, string>>;
  actions: DraftActions;
};

const useDraftStore = create<DraftState>()((set, get) => {
  const keep = (space: Space, text: string): void => {
    set(({ texts }) => ({ texts: { ...texts, [keyOf(space)]: text } }));
    writeDraft(space, text);
  };

  return {
    texts: {},
    actions: {
      change: keep,
      clear: (space) => {
        keep(space, "");
      },
      restore: (space, text) => {
        if (textOf(get(), space) === "") {
          keep(space, text);
        }
      },
    },
  };
});

function keyOf(space: Space): string {
  return space ?? "";
}

function textOf(state: DraftState, space: Space): string {
  return state.texts[keyOf(space)] ?? readDraft(space);
}

export function useDraft(space: Space): string {
  return useDraftStore((state) => textOf(state, space));
}

export function useDraftActions(): DraftActions {
  return useDraftStore((state) => state.actions);
}
