import type { ReactNode } from "react";

import { Field, FieldLabel } from "~/components/ui/field";

type InputRowProps = {
  htmlFor: string | null;
  label: string;
  mark: ReactNode;
  invalid?: boolean;
  children: ReactNode;
};

export function InputRow({
  htmlFor,
  label,
  mark,
  invalid = false,
  children,
}: InputRowProps) {
  const text = (
    <span className="min-w-0 wrap-anywhere">
      {label} {mark}
    </span>
  );
  return (
    <Field
      data-invalid={invalid || undefined}
      className="@md/field-group:flex-row @md/field-group:items-start @md/field-group:gap-3"
    >
      {htmlFor === null ? (
        <FieldLabel
          asChild
          className="@md/field-group:w-30 @md/field-group:shrink-0 @md/field-group:mt-2"
        >
          <span aria-hidden="true">{text}</span>
        </FieldLabel>
      ) : (
        <FieldLabel
          htmlFor={htmlFor}
          className="@md/field-group:w-30 @md/field-group:shrink-0 @md/field-group:mt-2"
        >
          {text}
        </FieldLabel>
      )}
      <div className="flex min-w-0 flex-col gap-2 @md/field-group:flex-1">
        {children}
      </div>
    </Field>
  );
}
