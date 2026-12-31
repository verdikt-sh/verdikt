import type { FlowInput, FlowSummary, Repo, SuggestAnswer } from "@repo/sdk";

import type { OfferedSkills } from "~/api/skill.queries";
import { FlowInputRow } from "~/components/flow-fields/flow-input-row";
import { FieldGroup } from "~/components/ui/field";
import type { CalledSkills } from "~/hooks/use-called-skills";
import { type FedLabel, useFedLabel } from "~/hooks/use-fed-label";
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

function FedLabelNote({ fed, value }: { fed: FedLabel; value: string }) {
  return (
    <p className="text-detail-muted">
      {fed.isNew(value)
        ? `New ${fed.key}: no task has it yet.`
        : `Sets the label ${fed.key} of the task.`}
    </p>
  );
}

function SuggestedInputRow({
  id,
  repo,
  flow,
  input,
  value,
  error,
  skills,
  called,
  kept,
  hidesLabel,
  onChange,
  onEdited,
}: {
  id: string;
  repo: Repo | null;
  flow: Pick<FlowSummary, "name" | "level" | "inputs" | "labels">;
  input: FlowInput;
  value: string;
  error: string | undefined;
  skills: OfferedSkills;
  called: CalledSkills;
  kept: boolean;
  hidesLabel: boolean;
  onChange: (value: string) => void;
  onEdited: () => void;
}) {
  const { answer, suggested } = useInputSuggestions({
    repo,
    flow: flow.name,
    input: input.name,
  });
  const fed = useFedLabel(flow, input);
  const known = suggested.suggestions;
  return (
    <FlowInputRow
      id={id}
      input={input}
      value={value}
      onChange={onChange}
      error={error}
      suggested={
        fed === null
          ? suggested
          : {
              ...suggested,
              suggestions: [
                ...known,
                ...fed.values
                  .filter((one) => !known.some(({ value: had }) => had === one))
                  .map((one) => ({ value: one, label: one })),
              ],
            }
      }
      feedsLabel={fed !== null}
      skills={skills}
      called={called}
      flowLevel={flow.level}
      kept={kept}
      hidesLabel={hidesLabel}
      onEdited={onEdited}
      note={
        <>
          <SuggestNote answer={answer} />
          {fed !== null && <FedLabelNote fed={fed} value={value} />}
        </>
      }
    />
  );
}

export function FlowFields({
  flow,
  repo,
  values,
  errors,
  skills,
  called,
  keptSecrets = NOTHING_KEPT,
  hidesLabels = false,
  idOf,
  onChange,
  onEdited,
}: {
  flow: Pick<FlowSummary, "name" | "level" | "inputs" | "labels">;
  repo: Repo | null;
  values: FormValues;
  errors: Readonly<Record<string, string | undefined>>;
  skills: OfferedSkills;
  called: CalledSkills;
  keptSecrets?: readonly string[];
  hidesLabels?: boolean;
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
          called={called}
          kept={keptSecrets.includes(input.name)}
          hidesLabel={hidesLabels}
          onEdited={onEdited}
          onChange={(value) => {
            onChange(input.name, value);
          }}
        />
      ))}
    </FieldGroup>
  );
}
