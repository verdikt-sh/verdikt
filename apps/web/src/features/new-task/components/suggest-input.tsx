import { type ComponentProps, useRef, useState } from "react";

import { FieldList, FieldListOption } from "~/components/ui/field-list";
import { Input } from "~/components/ui/input";
import type { InputSuggestions } from "~/features/new-task/hooks/use-input-suggestions";
import { useListKeys } from "~/features/new-task/hooks/use-list-keys";

const PICK_KEYS: readonly string[] = ["Enter"];

const COMBOBOX_TYPES: readonly SuggestInputType[] = ["text", "url"];

type SuggestInputType = "text" | "url" | "number" | "date";

type SuggestInputProps = Omit<
  ComponentProps<typeof Input>,
  "type" | "value" | "onChange" | "onBlur" | "onKeyUp" | "ref"
> & {
  type: SuggestInputType;
  value: string;
  onChange: (value: string) => void;
  onEdited: (() => void) | undefined;
  suggested: InputSuggestions;
};

export function SuggestInput({
  type,
  value,
  onChange,
  onEdited,
  suggested: { suggestions, loading, search },
  ...props
}: SuggestInputProps) {
  const field = useRef<HTMLInputElement>(null);
  const [asked, setAsked] = useState(false);
  const [typed, setTyped] = useState(false);
  const [startsAtFirst, setStartsAtFirst] = useState(false);
  const wanted = typed ? value.trim().toLowerCase() : "";
  const offered = suggestions.filter((suggestion) =>
    [suggestion.label, suggestion.value].some((text) =>
      text.toLowerCase().includes(wanted),
    ),
  );
  const open = asked && offered.length > 0;
  const waits = asked && loading;
  const isCombobox = COMBOBOX_TYPES.includes(type);
  const at = (): DOMRect =>
    field.current?.getBoundingClientRect() ?? new DOMRect();
  const close = (): void => {
    setAsked(false);
  };

  const pick = (index: number): void => {
    const picked = offered[index];
    if (picked === undefined) {
      return;
    }
    close();
    setTyped(false);
    search("");
    onChange(picked.value);
  };
  const list = useListKeys({
    keys: offered.map((suggestion) => suggestion.value),
    startsAtFirst,
    pickKeys: PICK_KEYS,
    onPick: pick,
    onClose: close,
  });
  const show = (by: "click" | "arrow"): void => {
    list.reset();
    setStartsAtFirst(by === "arrow");
    setAsked(true);
    search(typed ? value : "");
  };

  return (
    <>
      <Input
        {...props}
        ref={field}
        type={type}
        value={value}
        autoComplete="off"
        role={isCombobox ? "combobox" : undefined}
        aria-autocomplete={isCombobox ? "list" : undefined}
        aria-expanded={isCombobox ? open : undefined}
        aria-controls={open ? list.listId : undefined}
        aria-activedescendant={open ? list.activeId : undefined}
        onFocus={() => {
          search(typed ? value : "");
        }}
        onClick={() => {
          show("click");
        }}
        onChange={(event) => {
          const next = event.target.value;
          list.reset();
          setStartsAtFirst(false);
          setAsked(true);
          setTyped(next !== "");
          search(next);
          onChange(next);
        }}
        onKeyDown={(event) => {
          if (open || (waits && event.key === "Escape")) {
            list.onKeyDown(event);
          } else if (waits && startsAtFirst && event.key === "Enter") {
            event.preventDefault();
          } else if (isCombobox && event.key === "ArrowDown") {
            event.preventDefault();
            show("arrow");
          }
        }}
        onKeyUp={onEdited}
        onBlur={() => {
          close();
          onEdited?.();
        }}
      />
      {open ? (
        <FieldList
          id={list.listId}
          field={field}
          at={at}
          onClose={close}
          aria-label="Suggestions"
        >
          {offered.map((suggestion, index) => (
            <FieldListOption
              key={suggestion.value}
              {...list.optionProps(index)}
            >
              <span className="min-w-0 truncate text-row">
                {suggestion.label}
              </span>
            </FieldListOption>
          ))}
        </FieldList>
      ) : null}
      {waits && !open ? (
        <FieldList waiting field={field} at={at} onClose={close}>
          <p className="px-2 py-1.5 text-row-muted">Loading the suggestions…</p>
        </FieldList>
      ) : null}
    </>
  );
}
