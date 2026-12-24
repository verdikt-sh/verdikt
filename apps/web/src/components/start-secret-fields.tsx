import type { StartSecret } from "@repo/sdk";
import type { RefObject } from "react";

import { ErrorLine } from "~/components/error-line";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import type { useSecretEntry } from "~/hooks/use-secret-entry";
import { messageOf, MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type StartSecretFieldsProps = {
  secrets: readonly StartSecret[];
  entry: ReturnType<typeof useSecretEntry>;
  first: RefObject<HTMLInputElement | null>;
};

function fieldIdOf(name: string): string {
  return `start-secret-${name}`;
}

export function focusSecret(name: string): void {
  document.getElementById(fieldIdOf(name))?.focus();
}

export function StartSecretFields({
  secrets,
  entry,
  first,
}: StartSecretFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      {secrets.map(({ name, found }, index) => {
        const id = fieldIdOf(name);
        const error = entry.errors[name];
        return (
          <Field key={name}>
            <FieldLabel htmlFor={id}>
              <span className="font-mono text-row">{name}</span>
            </FieldLabel>
            <Input
              id={id}
              ref={index === 0 ? first : undefined}
              type="password"
              autoComplete="off"
              spellCheck={false}
              readOnly={entry.saving}
              aria-invalid={error === undefined ? undefined : true}
              aria-describedby={error === undefined ? undefined : `${id}-error`}
              value={entry.values[name] ?? ""}
              onChange={(event) => {
                entry.change(name, event.target.value);
              }}
            />
            {error !== undefined && (
              <ErrorLine id={`${id}-error`} text={error} />
            )}
            {found === "limited" && (
              <p className="text-note-muted">
                {MESSAGES["SECRET.OPENED"].text}
              </p>
            )}
          </Field>
        );
      })}
      <p className="text-note-muted">
        {messageOf("SECRET.KEPT", { device: THIS_DEVICE.device }).text}
      </p>
    </div>
  );
}
