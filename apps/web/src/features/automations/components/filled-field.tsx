import { type ReactNode, useRef, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { FieldDescription, FieldError } from "~/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { InputRow } from "~/features/automations/components/input-row";
import type { TriggerForm } from "~/features/automations/hooks/use-trigger-form";
import type { EventField } from "~/features/automations/lib/event-fills";
import { focusField } from "~/features/automations/lib/focus-field";

type FilledFieldProps = {
  id: string;
  name: string;
  label: string;
  mark: ReactNode;
  about: string | null;
  trigger: TriggerForm;
  error: string | undefined;
  picks?: boolean;
  emptied?: { isEmpty: boolean; onEmpty: () => void } | null;
  children: ReactNode;
};

const TYPED = "typed";

const NOTHING = "nothing";

const FROM_EVENT = "event:";

function offeredWith(
  fields: readonly EventField[] | null,
  field: string | null,
): readonly EventField[] {
  const offered = fields ?? [];
  return field === null || offered.some(({ name }) => name === field)
    ? offered
    : [...offered, { name: field, label: field }];
}

function FillNote({
  id,
  wrong,
  about,
}: {
  id: string;
  wrong: string | undefined;
  about: string | null;
}) {
  if (wrong !== undefined) {
    return <FieldError id={id}>{wrong}</FieldError>;
  }
  return about === null ? null : (
    <FieldDescription id={id} scale="note">
      {about}
    </FieldDescription>
  );
}

export function FilledField({
  id,
  name,
  label,
  mark,
  about,
  trigger: { fields, fills, changeFill },
  error,
  picks = false,
  emptied = null,
  children,
}: FilledFieldProps) {
  const choseTyped = useRef(false);
  const [typing, setTyping] = useState(false);
  const field = fills[name] ?? null;
  const isEmpty = field === null && !typing && emptied?.isEmpty === true;
  const isTyped = field === null && !isEmpty;
  const own = isEmpty ? NOTHING : TYPED;
  const fromId = isTyped ? `${id}-from` : id;
  const wrong = isTyped ? undefined : error;
  const says = wrong ?? (isTyped ? null : about);

  const choose = (value: string): void => {
    choseTyped.current = value === TYPED;
    setTyping(value === TYPED);
    if (value === NOTHING) {
      emptied?.onEmpty();
    } else {
      changeFill(name, value === TYPED ? null : value.slice(FROM_EVENT.length));
    }
  };

  return (
    <InputRow
      htmlFor={fromId}
      label={label}
      mark={mark}
      invalid={wrong !== undefined}
    >
      <Select
        value={field === null ? own : `${FROM_EVENT}${field}`}
        onValueChange={choose}
      >
        <SelectTrigger
          id={fromId}
          className="w-full"
          aria-invalid={wrong === undefined ? undefined : true}
          aria-describedby={says === null ? undefined : `${id}-fill`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          position="popper"
          onCloseAutoFocus={(event) => {
            if (choseTyped.current) {
              choseTyped.current = false;
              event.preventDefault();
              focusField(id);
            }
          }}
        >
          <SelectGroup>
            <SelectLabel>From what the tool finds</SelectLabel>
            {offeredWith(fields, field).map((one) => (
              <SelectItem
                key={one.name}
                value={`${FROM_EVENT}${one.name}`}
                textValue={one.label}
              >
                <Badge variant="source">{one.label}</Badge>
              </SelectItem>
            ))}
          </SelectGroup>
          <SelectGroup>
            <SelectLabel>The same every time</SelectLabel>
            <SelectItem value={TYPED}>
              {picks ? "A value you choose" : "A value you type"}
            </SelectItem>
            {emptied !== null && (
              <SelectItem value={NOTHING}>
                <span className="text-muted-foreground">Nothing</span>
              </SelectItem>
            )}
          </SelectGroup>
        </SelectContent>
      </Select>
      <FillNote id={`${id}-fill`} wrong={wrong} about={says} />
      {isTyped && (
        <div
          onFocus={() => {
            setTyping(true);
          }}
        >
          {children}
        </div>
      )}
    </InputRow>
  );
}
