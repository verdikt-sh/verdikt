import type { Label } from "@repo/sdk/label";
import { create } from "zustand";

import { focusedElement } from "~/lib/focused-element";
import type { Space } from "~/lib/in-space";
import type { TakenKey } from "~/lib/new-task-labels";

type NamingAsk = { taskId: string | null; orgId: Space; label: Label };

export type LabelAsk =
  | { kind: "task"; taskId: string; typed?: string; page?: string }
  | { kind: "draft"; taskId: null; draft: string; typed?: string }
  | (NamingAsk & { kind: "rename"; onRenamed?: (to: Label) => void })
  | (NamingAsk & { kind: "hide"; onHiding?: () => void });

export type LabelAskProps<Kind extends LabelAsk["kind"]> = {
  ask: Extract<LabelAsk, { kind: Kind }>;
  opener: HTMLElement | null;
  onClose: () => void;
};

type LabelDialogActions = {
  open: (ask: LabelAsk, opener?: HTMLElement | null) => void;
  close: () => void;
  offerDraft: (draft: string) => () => void;
  leaveOut: (taken: readonly TakenKey[]) => void;
};

type LabelDialogState = {
  ask: LabelAsk | null;
  asked: number;
  opener: HTMLElement | null;
  draft: string | null;
  taken: readonly TakenKey[];
  actions: LabelDialogActions;
};

const NOTHING_TAKEN: readonly TakenKey[] = [];

const useLabelDialogStore = create<LabelDialogState>()((set) => ({
  ask: null,
  asked: 0,
  opener: null,
  draft: null,
  taken: NOTHING_TAKEN,
  actions: {
    open: (ask, opener = focusedOutsideMenus()) => {
      set(({ asked }) => ({ ask, asked: asked + 1, opener }));
    },
    close: () => {
      set({ ask: null });
    },
    offerDraft: (draft) => {
      set({ draft });
      return () => {
        set(({ ask }) => ({
          draft: null,
          taken: NOTHING_TAKEN,
          ask: ask?.kind === "draft" ? null : ask,
        }));
      };
    },
    leaveOut: (taken) => {
      set({ taken });
    },
  },
}));

function focusedOutsideMenus(): HTMLElement | null {
  const focused = focusedElement();
  const menu = focused?.closest("[role=menu]") ?? null;
  if (menu === null) {
    return focused;
  }
  const trigger = menu.getAttribute("aria-labelledby");
  return trigger === null ? null : document.getElementById(trigger);
}

export function useLabelDialog(): Omit<LabelDialogState, "actions"> {
  const ask = useLabelDialogStore((state) => state.ask);
  const asked = useLabelDialogStore((state) => state.asked);
  const opener = useLabelDialogStore((state) => state.opener);
  const draft = useLabelDialogStore((state) => state.draft);
  const taken = useLabelDialogStore((state) => state.taken);
  return { ask, asked, opener, draft, taken };
}

export function useLabelDialogActions(): LabelDialogActions {
  return useLabelDialogStore((state) => state.actions);
}
