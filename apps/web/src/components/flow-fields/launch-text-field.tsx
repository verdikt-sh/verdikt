import type { FlowDetail } from "@repo/sdk";

import { PromptInput } from "~/components/flow-fields/prompt-input";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import type { CalledSkills } from "~/hooks/use-called-skills";
import { LAUNCH_TEXT_LABEL } from "~/lib/launch-ask";

const NUMBERS = new Intl.ListFormat("en");

function givenTo(steps: FlowDetail["steps"]): string {
  const numbers = steps.flatMap(({ takesLaunchText }, index) =>
    takesLaunchText ? [String(index + 1)] : [],
  );
  return numbers.length === 0
    ? ""
    : ` Given to ${numbers.length === 1 ? "step" : "steps"} ${NUMBERS.format(numbers)}.`;
}

export function LaunchTextField({
  steps,
  id,
  value,
  error,
  called,
  hidesLabel = false,
  onChange,
}: {
  steps: FlowDetail["steps"];
  id: string;
  value: string;
  error: string | undefined;
  called: CalledSkills;
  hidesLabel?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id} className={hidesLabel ? "sr-only" : undefined}>
        {LAUNCH_TEXT_LABEL}
        <span aria-hidden="true" className="text-destructive">
          *
        </span>
      </FieldLabel>
      <FieldDescription id={`${id}-about`} scale="note">
        {`A ticket, a link or a few words.${givenTo(steps)}`}
      </FieldDescription>
      <PromptInput
        id={id}
        called={called}
        aria-required
        aria-invalid={error !== undefined || undefined}
        aria-describedby={`${id}-about${error === undefined ? "" : ` ${id}-error`}`}
        value={value}
        onChange={onChange}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}
