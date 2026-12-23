import type { FlowDetail, FlowInput, SuggestAnswer } from "@repo/sdk";
import { Rocket } from "lucide-react";

import { Card } from "~/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field";
import { Textarea } from "~/components/ui/textarea";
import { FlowInputRow } from "~/features/new-task/components/flow-input-row";
import { useInputSuggestions } from "~/features/new-task/hooks/use-input-suggestions";
import type { FormValues } from "~/features/new-task/lib/flow-form";
import { stepTitleOf } from "~/lib/flow-step";
import { LAUNCH_TEXT_LABEL, textStepsOf } from "~/lib/launch-ask";
import { MESSAGES } from "~/lib/messages";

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

export function LaunchTextField({
  flow,
  id,
  value,
  error,
  onChange,
}: {
  flow: FlowDetail;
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
      <div>
        <FieldDescription id={`${id}-about`}>
          A ticket, a link or a few words. Goes to{" "}
          <span className="font-mono">
            {[...new Set(textStepsOf(flow).map(stepTitleOf))].join(", ")}
          </span>
          .
        </FieldDescription>
      </div>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

export function NothingToFill({ token }: { token: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
      <Card
        aria-hidden="true"
        size="list"
        tone="code"
        className="mb-2 size-9 items-center justify-center"
      >
        <Rocket className="size-4 text-muted-foreground" />
      </Card>
      <p className="text-item-title">Ready to launch</p>
      <p className="text-body-muted">
        {token} needs nothing from you to start.
      </p>
    </div>
  );
}
