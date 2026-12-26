import type {
  FlowDetail,
  FlowInput,
  FlowSummary,
  Repo,
  SuggestAnswer,
} from "@repo/sdk";
import { Rocket } from "lucide-react";

import type { OfferedSkills } from "~/api/skill.queries";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field";
import { FlowInputRow } from "~/features/new-task/components/flow-input-row";
import { PaneNote } from "~/features/new-task/components/pane-note";
import { PromptInput } from "~/features/new-task/components/prompt-input";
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
  return answer?.kind === "failed" ? (
    <p className="text-detail-muted">{MESSAGES["FLOW_SUGGEST.FAILED"].text}</p>
  ) : null;
}

function SuggestedInputRow({
  id,
  repo,
  flow,
  input,
  value,
  error,
  skills,
  onChange,
  onEdited,
}: {
  id: string;
  repo: Repo | null;
  flow: Pick<FlowSummary, "name" | "level" | "inputs">;
  input: FlowInput;
  value: string;
  error: string | undefined;
  skills: OfferedSkills;
  onChange: (value: string) => void;
  onEdited: () => void;
}) {
  const { answer, suggested } = useInputSuggestions({
    repo,
    flow: flow.name,
    input: input.name,
  });
  return (
    <FlowInputRow
      id={id}
      input={input}
      value={value}
      onChange={onChange}
      error={error}
      suggested={suggested}
      skills={skills}
      flowLevel={flow.level}
      onEdited={onEdited}
      note={<SuggestNote answer={answer} />}
    />
  );
}

export function FlowFields({
  flow,
  repo,
  values,
  errors,
  skills,
  idOf,
  onChange,
  onEdited,
}: {
  flow: Pick<FlowSummary, "name" | "level" | "inputs">;
  repo: Repo | null;
  values: FormValues;
  errors: Readonly<Record<string, string | undefined>>;
  skills: OfferedSkills;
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
          repo={repo}
          flow={flow}
          input={input}
          value={values[input.name] ?? ""}
          error={errors[input.name]}
          skills={skills}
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
  skills,
  onChange,
}: {
  steps: FlowDetail["steps"];
  id: string;
  value: string;
  error: string | undefined;
  skills: OfferedSkills;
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
      <FieldDescription id={`${id}-about`} scale="note">
        {`A ticket, a link or a few words.${givenTo(steps)}`}
      </FieldDescription>
      <PromptInput
        id={id}
        skills={skills}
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

export function NothingToFill({ token }: { token: string }) {
  return (
    <PaneNote icon={Rocket} title="Ready to launch">
      {token} needs nothing from you to start.
    </PaneNote>
  );
}
