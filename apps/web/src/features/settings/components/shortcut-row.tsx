import {
  bindingsIn,
  type Keymap,
  type ShortcutBinding,
} from "@repo/sdk/electron-bridge";
import { RotateCcw } from "lucide-react";
import { Fragment, useEffect, useId, useRef } from "react";

import { Button } from "~/components/ui/button";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useFoundSetting } from "~/features/settings/hooks/use-found-setting";
import type {
  ShortcutEdit,
  TakenChords,
} from "~/features/settings/hooks/use-shortcut-edit";
import type { ListedShortcut } from "~/features/settings/lib/shortcut-changes";
import { shortcutSettingId } from "~/features/settings/lib/shortcut-settings";
import { chordKeys, chordsOf } from "~/lib/shortcut-keys";

type ShortcutRowProps = {
  shortcut: ListedShortcut;
  keymap: Keymap;
  edit: ShortcutEdit | null;
  changed: boolean;
  onRecord: () => void;
  onCancel: () => void;
  onReplace: () => void;
  onReset: () => void;
};

const MACOS_NOTES: Partial<Record<ListedShortcut["id"], string>> = {
  "go-to-tab":
    "macOS keeps these keys while Mission Control uses them to switch desktops.",
};

function terminalNote(
  bindings: readonly ShortcutBinding[],
  platform: string,
): string | null {
  const yielding = bindings.find((binding) => binding.yieldsToTerminal);
  return yielding === undefined
    ? null
    : `The terminal keeps ${chordKeys(yielding, platform).join("")} while it has the focus.`;
}

function Chords({
  bindings,
  platform,
}: {
  bindings: readonly ShortcutBinding[];
  platform: string;
}) {
  if (bindings.length === 0) {
    return <span className="text-note-muted">Not set</span>;
  }
  return chordsOf(bindings, platform).map((keys, index) => (
    <Fragment key={keys.join(" ")}>
      {index > 0 && <span className="text-note-muted">or</span>}
      <KbdGroup>
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
    </Fragment>
  ));
}

function Taken({
  taken,
  asked,
  onReplace,
  onLeave,
  onEscape,
}: {
  taken: TakenChords;
  asked: boolean;
  onReplace: () => void;
  onLeave: () => void;
  onEscape: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asked) button.current?.focus();
  }, [asked]);
  return (
    <>
      <span className="min-w-0">Used by {taken.by}</span>
      <Button
        ref={button}
        size="xs"
        variant="outline"
        tabIndex={asked ? 0 : -1}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={onReplace}
        onBlur={asked ? onLeave : undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onEscape();
          }
        }}
      >
        Replace
      </Button>
    </>
  );
}

function ResetButton({
  label,
  onReset,
}: {
  label: string;
  onReset: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={`Reset ${label}`}
          onClick={onReset}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Back to the default</TooltipContent>
    </Tooltip>
  );
}

export function ShortcutRow({
  shortcut,
  keymap,
  edit,
  changed,
  onRecord,
  onCancel,
  onReplace,
  onReset,
}: ShortcutRowProps) {
  const { id, label, editable } = shortcut;
  const { platform } = keymap;
  const row = useRef<HTMLLIElement>(null);
  const settingId = shortcutSettingId(id);
  useFoundSetting(row, settingId);
  const button = useRef<HTMLButtonElement>(null);
  const nameId = useId();
  const keysId = useId();
  const recording = edit?.recording === true;
  const taken = edit?.taken ?? null;
  const bindings = bindingsIn(keymap, id);
  const note =
    (platform === "darwin" ? MACOS_NOTES[id] : undefined) ??
    terminalNote(bindings, platform);
  const chords = <Chords bindings={bindings} platform={platform} />;
  const backToRow = (act: () => void) => () => {
    act();
    button.current?.focus();
  };

  return (
    <li
      ref={row}
      data-setting={settingId}
      className="relative flex min-h-9 items-center gap-3 py-1 text-item"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {note !== null && <span className="block text-note-muted">{note}</span>}
      </span>
      <span id={nameId} hidden>
        Change the shortcut of {label}
      </span>
      <span
        role="alert"
        className="relative z-1 flex min-w-0 items-center gap-2 text-command text-warning empty:hidden"
      >
        {edit?.refusal}
        {taken !== null && (
          <Taken
            taken={taken}
            asked={!recording}
            onReplace={backToRow(onReplace)}
            onLeave={onCancel}
            onEscape={backToRow(onCancel)}
          />
        )}
      </span>
      {editable ? (
        <Button
          ref={button}
          variant="keys"
          size="keys"
          aria-labelledby={`${nameId} ${keysId}`}
          data-recording={recording}
          onClick={() => {
            if (!recording) onRecord();
          }}
          onBlur={() => {
            if (recording) onCancel();
          }}
        >
          <span id={keysId} className="flex items-center gap-1.5">
            {recording && taken === null && (
              <span className="text-note-muted">Press keys…</span>
            )}
            {recording && taken !== null && (
              <Chords
                bindings={taken.wanted.chords.map((chord) => ({
                  ...chord,
                  yieldsTo: [],
                  yieldsToTerminal: false,
                }))}
                platform={platform}
              />
            )}
            {!recording && chords}
          </span>
        </Button>
      ) : (
        <span className="flex h-7 shrink-0 items-center gap-1.5">
          <span className="mr-1.5 text-note-muted">Fixed</span>
          {chords}
        </span>
      )}
      {changed && edit === null && (
        <span className="absolute left-full ml-2">
          <ResetButton label={label} onReset={backToRow(onReset)} />
        </span>
      )}
    </li>
  );
}
