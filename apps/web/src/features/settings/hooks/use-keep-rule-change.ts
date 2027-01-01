import type {
  KeepRuleName,
  KeepRulePreview,
  KeepRules,
  PreviewKeepRuleInput,
  StorageChoicesChange,
} from "@repo/sdk";
import { useRef, useState } from "react";

import { usePreviewKeepRule } from "~/features/settings/api/device-storage.mutations";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import {
  type DeletionRuleName,
  isDeletionRule,
  isMoveRule,
  KEEP_OPTIONS,
  keepOptionOf,
  keepStepOf,
  type MoveRuleName,
} from "~/features/settings/lib/keep-options";
import type { StorageView } from "~/features/settings/lib/storage-view";
import { whenSaved } from "~/features/settings/lib/when-saved";
import { notifyFailure } from "~/lib/notify";

export const INHERITED = "inherited";

type AskedOf =
  | { type: "deletion"; name: DeletionRuleName }
  | { type: "move"; name: MoveRuleName }
  | { type: "reset" };

type Asked = {
  of: AskedOf;
  scope: string;
  chosen: { name: KeepRuleName; optionId: string } | null;
  opener: HTMLElement | null;
  change: StorageChoicesChange;
  preview: KeepRulePreview | null;
};

type KeepRuleAsked = AskedOf & {
  opener: HTMLElement | null;
  preview: KeepRulePreview;
};

export type ChooseKeep = (input: {
  name: KeepRuleName;
  optionId: string;
  opener: HTMLElement | null;
}) => void;

export type KeepRuleChange = {
  shown: (name: KeepRuleName) => string;
  choose: ChooseKeep;
  reset: (opener: HTMLElement | null) => void;
  isResetting: boolean;
  asked: KeepRuleAsked | null;
  close: () => void;
  confirm: (onSaved?: () => void) => void;
};

function changeTo(
  scope: string,
  {
    name,
    keep,
  }: { name: KeepRuleName; keep: Partial<KeepRules> | typeof INHERITED },
): StorageChoicesChange {
  return keep === INHERITED
    ? { type: "inherit", scope, keep: [name], send: [] }
    : { type: "choose", scope, keep, send: {} };
}

function askedBy(name: KeepRuleName): AskedOf | null {
  if (isMoveRule(name)) {
    return { type: "move", name };
  }
  return isDeletionRule(name) ? { type: "deletion", name } : null;
}

function askedOf(asked: Asked | null): KeepRuleAsked | null {
  const preview = asked?.preview ?? null;
  return asked === null || preview === null
    ? null
    : { ...asked.of, opener: asked.opener, preview };
}

function lessKept({ settings, defaults }: StorageView): Partial<KeepRules> {
  return settings.chosenKeep.reduce<Partial<KeepRules>>((kept, name) => {
    const target = keepOptionOf(name, defaults.keep);
    const from = keepOptionOf(name, settings.keep).id;
    return keepStepOf(name, { from, to: target.id }) === "apply"
      ? kept
      : { ...kept, ...target.keep };
  }, {});
}

export function useKeepRuleChange(view: StorageView): KeepRuleChange {
  const { scope, settings, defaults, isDefault } = view;
  const [held, setHeld] = useState<Asked | null>(null);
  const latest = useRef<Asked | null>(null);
  const change = useStorageChange();
  const preview = usePreviewKeepRule({
    onError: (error) => {
      notifyFailure(error, "UNEXPECTED");
    },
  });
  const asked = held?.scope === scope ? held : null;
  const setAsked = (next: Asked | null): void => {
    latest.current = next;
    setHeld(next);
  };
  const askWith = (
    waiting: Asked,
    keep: PreviewKeepRuleInput["keep"],
  ): void => {
    setAsked(waiting);
    preview.mutate(
      { scope, keep },
      {
        onSuccess: (read) => {
          if (latest.current !== waiting) {
            return;
          }
          if (waiting.of.type !== "move" && read.count === 0) {
            setAsked(null);
            change.mutate(waiting.change);
            return;
          }
          setAsked({ ...waiting, preview: read });
        },
        onError: () => {
          if (latest.current === waiting) {
            setAsked(null);
          }
        },
      },
    );
  };
  return {
    shown: (name) => {
      if (asked?.chosen?.name === name) {
        return asked.chosen.optionId;
      }
      return isDefault || settings.chosenKeep.includes(name)
        ? keepOptionOf(name, settings.keep).id
        : INHERITED;
    },
    choose: ({ name, optionId, opener }) => {
      const inherits = optionId === INHERITED;
      const target = inherits
        ? keepOptionOf(name, defaults.keep)
        : KEEP_OPTIONS[name].find(({ id }) => id === optionId);
      if (target === undefined) {
        return;
      }
      const wanted = changeTo(scope, {
        name,
        keep: inherits ? INHERITED : target.keep,
      });
      const from = keepOptionOf(name, settings.keep).id;
      const of = askedBy(name);
      if (
        of === null ||
        keepStepOf(name, { from, to: target.id }) === "apply"
      ) {
        setAsked(null);
        change.mutate(wanted);
        return;
      }
      askWith(
        {
          of,
          scope,
          chosen: { name, optionId },
          opener,
          change: wanted,
          preview: null,
        },
        target.keep,
      );
    },
    reset: (opener) => {
      const keep = lessKept(view);
      const wanted: StorageChoicesChange = { type: "reset", scope };
      if (Object.keys(keep).length === 0) {
        change.mutate(wanted);
        return;
      }
      askWith(
        {
          of: { type: "reset" },
          scope,
          chosen: null,
          opener,
          change: wanted,
          preview: null,
        },
        keep,
      );
    },
    isResetting: asked?.of.type === "reset" && asked.preview === null,
    asked: askedOf(asked),
    close: () => {
      setAsked(null);
    },
    confirm: (onSaved) => {
      if (asked !== null) {
        void whenSaved(change.mutateAsync(asked.change), () => onSaved?.());
      }
    },
  };
}
