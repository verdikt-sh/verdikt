import {
  chordOf,
  chordRefusal,
  type Keymap,
  type KeyPress,
  type ShortcutId,
  type ShortcutChanges,
} from "@repo/sdk/electron-bridge";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

import {
  defaultsOf,
  namesOf,
  ownersOf,
  refusalWords,
  type WantedChords,
  withChords,
  withDefaults,
} from "~/features/settings/lib/shortcut-changes";
import { onShortcutPress, recordShortcut } from "~/lib/host";

export type TakenChords = { by: string; wanted: WantedChords };

export type ShortcutEdit = {
  id: ShortcutId;
  recording: boolean;
  refusal: string | null;
  taken: TakenChords | null;
};

type EditedShortcuts = {
  keymap: Keymap;
  changes: ShortcutChanges;
  onChange: (changes: ShortcutChanges) => void;
};

type LabelledKeyboard = {
  getLayoutMap(): Promise<{ get(code: string): string | undefined }>;
};

type KeyLabels = (code: string) => string | null;

const NO_KEY_LABELS: KeyLabels = () => null;

function isLabelledKeyboard(value: unknown): value is LabelledKeyboard {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "getLayoutMap") === "function"
  );
}

async function readKeyLabels(): Promise<KeyLabels> {
  const keyboard: unknown = Reflect.get(navigator, "keyboard");
  if (!isLabelledKeyboard(keyboard)) {
    return NO_KEY_LABELS;
  }
  try {
    const labels = await keyboard.getLayoutMap();
    return (code) => labels.get(code) ?? null;
  } catch {
    return NO_KEY_LABELS;
  }
}

function isBare(press: KeyPress): boolean {
  return !press.meta && !press.ctrl && !press.alt && !press.shift;
}

export function useShortcutEdit({
  keymap,
  changes,
  onChange,
}: EditedShortcuts) {
  const [edit, setEdit] = useState<ShortcutEdit | null>(null);
  const labels = useRef<KeyLabels>(NO_KEY_LABELS);
  const { platform } = keymap;

  const cancel = (): void => {
    if (edit?.recording === true) {
      recordShortcut(false);
    }
    setEdit(null);
  };
  const give = (wanted: WantedChords): void => {
    onChange(withChords(changes, { keymap, wanted }));
    cancel();
  };
  const replace = (): void => {
    if (edit !== null && edit.taken !== null) {
      give(edit.taken.wanted);
    }
  };
  const start = (id: ShortcutId): void => {
    recordShortcut(true);
    setEdit({ id, recording: true, refusal: null, taken: null });
    void readKeyLabels().then((read) => {
      labels.current = read;
    });
  };
  const reset = (id: ShortcutId): void => {
    const wanted = defaultsOf(id, platform);
    const owners = ownersOf({ keymap, wanted });
    if (owners.length === 0) {
      give(wanted);
      return;
    }
    setEdit({
      id,
      recording: false,
      refusal: null,
      taken: { by: namesOf(owners), wanted },
    });
  };
  const resetAll = (): void => {
    onChange(withDefaults(changes, platform));
    cancel();
  };

  const choose = (press: KeyPress, current: ShortcutEdit): void => {
    const refuse = (refusal: string): void => {
      setEdit({ ...current, refusal, taken: null });
    };
    const refusal = chordRefusal(press, platform);
    if (refusal !== null) {
      refuse(refusalWords(refusal, { platform, press }));
      return;
    }
    const chord = chordOf(press, labels.current(press.code));
    const wanted = { id: current.id, chords: [chord], press };
    const owners = ownersOf({ keymap, wanted });
    const fixed = owners.filter(({ editable }) => !editable);
    if (fixed.length > 0) {
      refuse(`Reserved for ${namesOf(fixed)}`);
    } else if (owners.length > 0) {
      setEdit({
        ...current,
        refusal: null,
        taken: { by: namesOf(owners), wanted },
      });
    } else {
      give(wanted);
    }
  };
  const heard = useEffectEvent((press: KeyPress | null) => {
    if (edit === null || !edit.recording) {
      return;
    }
    if (press === null) {
      setEdit(null);
    } else if (isBare(press) && press.key === "Escape") {
      cancel();
    } else if (isBare(press) && ["Backspace", "Delete"].includes(press.key)) {
      give({ id: edit.id, chords: [], press: null });
    } else if (isBare(press) && press.key === "Enter" && edit.taken !== null) {
      replace();
    } else {
      choose(press, edit);
    }
  });
  useEffect(() => {
    const stop = onShortcutPress((press) => {
      flushSync(() => {
        heard(press);
      });
    });
    return () => {
      stop();
      recordShortcut(false);
    };
  }, []);

  return { edit, start, cancel, replace, reset, resetAll };
}
