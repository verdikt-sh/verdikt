import type { ComponentProps, ReactNode } from "react";

import { ErrorLine } from "~/components/error-line";
import { FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

type FieldLineProps = Omit<
  ComponentProps<typeof Input>,
  "id" | "onChange" | "aria-invalid" | "aria-describedby"
> & {
  id: string;
  label: string;
  error: { text: ReactNode; offline: boolean } | null;
  refusedBy?: string | undefined;
  onChange: (value: string) => void;
};

type FormFootProps = { note: ReactNode; children: ReactNode };

export function FieldLine({
  id,
  label,
  error,
  refusedBy,
  onChange,
  ...input
}: FieldLineProps) {
  const errorId = `${id}-error`;
  const describedBy = error === null ? refusedBy : errorId;
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-1 py-2">
      <FieldLabel
        tone="item"
        htmlFor={id}
        className="flex min-h-8 flex-[1_1_10rem]"
      >
        {label}
      </FieldLabel>
      <div className="flex min-w-0 flex-[1.5_1_18rem] flex-col gap-1.5">
        <Input
          {...input}
          id={id}
          aria-invalid={describedBy !== undefined || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
        {error !== null && (
          <ErrorLine id={errorId} text={error.text} offline={error.offline} />
        )}
      </div>
    </div>
  );
}

export function FormFoot({ note, children }: FormFootProps) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
      <div className="min-w-0 flex-[1_1_12rem] text-item-detail-muted">
        {note}
      </div>
      {children}
    </div>
  );
}
