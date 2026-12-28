import type { UsedLabel } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { Check, Plus } from "lucide-react";
import { useRef, useState } from "react";

import { LabelFace } from "~/components/label-chip";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "~/components/ui/command";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import {
  firstToSet,
  type LabelOption,
  labelOptions,
  openingOrder,
} from "~/features/labels/lib/label-options";
import { formatCount } from "~/lib/format";
import type { TakenKey } from "~/lib/new-task-labels";

type LabelPickerProps = {
  title: string;
  used: readonly UsedLabel[] | null;
  typed: string | undefined;
  chosen: readonly Label[];
  taken?: readonly TakenKey[] | undefined;
  opener: HTMLElement | null;
  onPick: (label: Label, picked: boolean) => void;
  onClose: () => void;
  onFieldFocus: () => void;
};

const NONE_USED: readonly UsedLabel[] = [];

const NOTHING_TAKEN: readonly TakenKey[] = [];

const EXAMPLE = "Type a name and a value, like client=acme, or a single word.";

function putCaretAfterPrefill({
  currentTarget: field,
}: React.FocusEvent<HTMLInputElement>): void {
  requestAnimationFrame(() => {
    if (field.selectionStart === 0) {
      field.setSelectionRange(field.value.length, field.value.length);
    }
  });
}

function OptionRow({
  option: { id, isNew, label, checked, note },
  onSelect,
}: {
  option: LabelOption;
  onSelect: () => void;
}) {
  return (
    <CommandItem value={id} aria-checked={checked} onSelect={onSelect}>
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
        {isNew ? (
          <Plus aria-hidden="true" />
        ) : (
          checked && <Check aria-hidden="true" className="text-foreground" />
        )}
      </span>
      {isNew && <span className="shrink-0 text-muted-foreground">Create</span>}
      <LabelFace label={label} />
      {note !== null && (
        <CommandShortcut
          title={note}
          className="max-w-2/5 min-w-16 shrink-9999 justify-end"
        >
          <span className="truncate">{note}</span>
        </CommandShortcut>
      )}
    </CommandItem>
  );
}

function actionOf({ checked, replaces }: LabelOption): string {
  if (checked) {
    return "Remove";
  }
  return replaces ? "Replace" : "Add";
}

function Hint({ keys, text }: { keys: readonly string[]; text: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <KbdGroup>
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
      {text}
    </span>
  );
}

function toldAgain(id: string, times: number): string {
  const trimmedByTheList = " ".repeat(times % 2);
  return `${id}${trimmedByTheList}`;
}

export function LabelPicker({
  title,
  used: known,
  typed: startsWith = "",
  chosen,
  taken = NOTHING_TAKEN,
  opener,
  onPick,
  onClose,
  onFieldFocus,
}: LabelPickerProps) {
  const used = known ?? NONE_USED;
  const [typed, setTyped] = useState(startsWith);
  const [order, setOrder] = useState(() => openingOrder(chosen, used));
  const [loaded, setLoaded] = useState(known !== null);
  const stays = useRef(false);
  const { options, left, refusal } = labelOptions({
    typed,
    used,
    chosen,
    taken,
    order,
  });
  const [active, setActive] = useState(() => firstToSet(options, startsWith));
  const [overruled, setOverruled] = useState(0);
  const movedIn = useRef<readonly LabelOption[] | null>(null);
  const current = options.find(({ id }) => id === active);

  if (!loaded && known !== null) {
    const loadedOrder = openingOrder(chosen, known);
    setLoaded(true);
    setOrder(loadedOrder);
    setActive(
      firstToSet(
        labelOptions({
          typed,
          used: known,
          chosen,
          taken,
          order: loadedOrder,
        }).options,
        typed,
      ),
    );
  }

  const type = (text: string, onTask: readonly Label[]): void => {
    setTyped(text);
    setActive(
      firstToSet(
        labelOptions({ typed: text, used, chosen: onTask, taken, order })
          .options,
        text,
      ),
    );
  };

  const pick = ({ label, checked }: LabelOption): void => {
    onPick(label, !checked);
    if (stays.current) {
      const others = chosen.filter(({ key }) => key !== label.key);
      type("", checked ? others : [...others, label]);
    } else {
      onClose();
    }
  };

  return (
    <CommandDialog
      open
      title={title}
      value={toldAgain(active, overruled)}
      onValueChange={(id) => {
        if (movedIn.current === options) {
          setActive(id);
          return;
        }
        setActive(firstToSet(options, typed));
        setOverruled((times) => times + 1);
      }}
      returnFocusTo={opener}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      onKeyDownCapture={(event) => {
        stays.current = event.shiftKey;
        movedIn.current = options;
      }}
      onPointerMoveCapture={() => {
        movedIn.current = options;
      }}
      onPointerDownCapture={(event) => {
        stays.current = event.shiftKey;
      }}
    >
      <CommandInput
        value={typed}
        onValueChange={(text) => {
          type(text, chosen);
        }}
        onFocus={(event) => {
          putCaretAfterPrefill(event);
          onFieldFocus();
        }}
        placeholder="client=acme, urgent…"
        aria-label={title}
        spellCheck={false}
      />
      <CommandList className="mb-1 max-h-[min(360px,50vh)]">
        {options.length > 0 && (
          <CommandGroup>
            {options.map((option) => (
              <OptionRow
                key={option.id}
                option={option}
                onSelect={() => {
                  pick(option);
                }}
              />
            ))}
          </CommandGroup>
        )}
        {options.length === 0 && (
          <p role="status" className="px-3 py-5 text-center text-body-muted">
            {refusal ?? EXAMPLE}
          </p>
        )}
        {left > 0 && (
          <p className="px-3 py-1.5 text-note-muted">
            {formatCount(left)} more. Type to narrow the list.
          </p>
        )}
      </CommandList>
      {current !== undefined && (
        <div className="-mx-1 -mb-1 flex h-9 items-center gap-4 border-t bg-muted/40 px-3.5 text-detail-muted">
          <Hint keys={["↵"]} text={actionOf(current)} />
          <Hint keys={["⇧", "↵"]} text="Keep open" />
        </div>
      )}
    </CommandDialog>
  );
}
