import { type ReactNode, useRef } from "react";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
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
  children: ReactNode;
};

const TYPED = "typed";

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

export function FilledField({
  id,
  name,
  label,
  mark,
  about,
  trigger: { fields, fills, changeFill },
  error,
  children,
}: FilledFieldProps) {
  const choseTyped = useRef(false);
  const field = fills[name] ?? null;
  const isTyped = field === null;
  const fromId = isTyped ? `${id}-from` : id;
  const wrong = isTyped ? undefined : error;
  const invalid = wrong === undefined ? undefined : true;
  const says = wrong ?? (isTyped ? null : about);
  return (
    <div className="flex flex-col gap-2">
      <Field data-invalid={invalid}>
        <FieldLabel htmlFor={fromId}>
          {label}
          {mark}
        </FieldLabel>
        <Select
          value={isTyped ? TYPED : `${FROM_EVENT}${field}`}
          onValueChange={(value) => {
            choseTyped.current = value === TYPED;
            changeFill(
              name,
              value === TYPED ? null : value.slice(FROM_EVENT.length),
            );
          }}
        >
          <SelectTrigger
            id={fromId}
            className="w-full"
            aria-invalid={invalid}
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
                <SelectItem key={one.name} value={`${FROM_EVENT}${one.name}`}>
                  {one.label}
                </SelectItem>
              ))}
            </SelectGroup>
            <SelectGroup>
              <SelectLabel>The same every time</SelectLabel>
              <SelectItem value={TYPED}>A value you type</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        {wrong === undefined ? (
          says !== null && (
            <FieldDescription id={`${id}-fill`} scale="note">
              {says}
            </FieldDescription>
          )
        ) : (
          <FieldError id={`${id}-fill`}>{wrong}</FieldError>
        )}
      </Field>
      {isTyped && children}
    </div>
  );
}
