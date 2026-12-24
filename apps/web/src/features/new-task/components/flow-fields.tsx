import type { FlowDetail, FlowInput, SuggestAnswer } from "@repo/sdk";
import { Rocket } from "lucide-react";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field";
import { Textarea } from "~/components/ui/textarea";
import { FlowInputRow } from "~/features/new-task/components/flow-input-row";
import { PaneNote } from "~/features/new-task/components/pane-note";
import { useInputSuggestions } from "~/features/new-task/hooks/use-input-suggestions";
import type { FormValues } from "~/features/new-task/lib/flow-form";
import { LAUNCH_TEXT_LABEL } from "~/lib/launch-ask";
import { MESSAGES } from "~/lib/messages";

const NUMBERS = new Intl.ListFormat("en");

function SuggestNote({ answer }: { answer: SuggestAnswer | null }) {
  if (answer?.kind === "untrusted") {
    return (
      <p className="text-detail-muted">
        {MESSAGES["FLOW_SUGGEST.UNTRUSTED"].text}
      </p>
    );
  }
  return answer?.kind === "failed" && answer.reason !== "superseded" ? (
    <p className="text-detail-muted">{MESSAGES["FLOW_SUGGEST.FAILED"].text}</p>
  ) : null;
}

function SuggestedInputRow({
  id,
  repoId,
  flow,
  input,
  value,
  error,
  onChange,
  onEdited,
}: {
  id: string;
  repoId: string | null;
  flow: FlowDetail;
  input: FlowInput;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
  onEdited: () => void;
}) {
  const { answer, ask } = useInputSuggestions({
    repoId,
    flow: flow.name,
    input: input.name,
    query: value,
    suggests: input.suggests,
  });
  return (
    <FlowInputRow
      id={id}
      input={input}
      value={value}
      onChange={onChange}
      error={error}
      suggestions={answer?.kind === "suggestions" ? answer.suggestions : []}
      onAsk={ask}
      onEdited={onEdited}
      note={<SuggestNote answer={answer} />}
    />
  );
}

export function FlowFields({
  flow,
  repoId,
  values,
  errors,
  idOf,
  onChange,
  onEdited,
}: {
  flow: FlowDetail;
  repoId: string | null;
  values: FormValues;
  errors: Readonly<Record<string, string | undefined>>;
  idOf: (input: string) => string;
  onChange: (input: string, value: string) => void;
  onEdited: () => void;
}) {
  return (
    <FieldGroup>
      {flow.inputs.map((input) => (
        <SuggestedInputRow
          key={input.name}
          id={idOf(input.name)}
          repoId={repoId}
          flow={flow}
          input={input}
          value={values[input.name] ?? ""}
          error={errors[input.name]}
          onEdited={onEdited}
          onChange={(value) => {
            onChange(input.name, value);
          }}
        />
      ))}
    </FieldGroup>
  );
}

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
  onChange,
}: {
  steps: FlowDetail["steps"];
  id: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id}>
        {LAUNCH_TEXT_LABEL}
        <span aria-hidden="true" className="text-destructive">
          *
        </span>
      </FieldLabel>
      <FieldDescription id={`${id}-about`}>
        {`A ticket, a link or a few words.${givenTo(steps)}`}
      </FieldDescription>
      <Textarea
        id={id}
        text="body"
        className="min-h-32 resize-y"
        aria-required
        aria-invalid={error !== undefined || undefined}
        aria-describedby={`${id}-about${error === undefined ? "" : ` ${id}-error`}`}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

export function EarlyField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <p role="status" className="text-note-muted">
        Reading the flow…
      </p>
      <div className="sr-only">
        <Textarea
          aria-label="First input"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      </div>
    </div>
  );
}

export function NothingToFill({ token }: { token: string }) {
  return (
    <PaneNote icon={Rocket} title="Ready to launch">
      {token} needs nothing from you to start.
    </PaneNote>
  );
}
