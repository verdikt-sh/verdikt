import type { FlowInput, FlowSummary, Repo, SuggestAnswer } from "@repo/sdk";

import type { OfferedSkills } from "~/api/skill.queries";
import { FlowInputRow } from "~/components/flow-fields/flow-input-row";
import { FieldGroup } from "~/components/ui/field";
import { useInputSuggestions } from "~/hooks/use-input-suggestions";
import type { FormValues } from "~/lib/flow-form";
import { MESSAGES } from "~/lib/messages";

const NOTHING_KEPT: readonly string[] = [];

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
  kept,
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
  kept: boolean;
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
      kept={kept}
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
  keptSecrets = NOTHING_KEPT,
  idOf,
  onChange,
  onEdited,
}: {
  flow: Pick<FlowSummary, "name" | "level" | "inputs">;
  repo: Repo | null;
  values: FormValues;
  errors: Readonly<Record<string, string | undefined>>;
  skills: OfferedSkills;
  keptSecrets?: readonly string[];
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
          kept={keptSecrets.includes(input.name)}
          onEdited={onEdited}
          onChange={(value) => {
            onChange(input.name, value);
          }}
        />
      ))}
    </FieldGroup>
  );
}
