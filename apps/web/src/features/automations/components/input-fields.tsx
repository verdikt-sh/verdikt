import type { FlowDetail, FlowInput } from "@repo/sdk";

import { FlowFields } from "~/components/flow-fields/flow-fields";
import { NeedMark } from "~/components/flow-fields/flow-input-row";
import { LaunchTextField } from "~/components/flow-fields/launch-text-field";
import { FieldError, FieldGroup } from "~/components/ui/field";
import { FilledField } from "~/features/automations/components/filled-field";
import { InputRow } from "~/features/automations/components/input-row";
import type { AutomationForm } from "~/features/automations/hooks/use-automation-form";
import type { TriggerForm } from "~/features/automations/hooks/use-trigger-form";
import { canFill } from "~/features/automations/lib/event-fills";
import type { FormProblems } from "~/features/automations/lib/form-problems";
import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import { controlOf, type FormControl, labelOf } from "~/lib/flow-form";
import { inputNeedOf } from "~/lib/flow-input";
import { LAUNCH_TEXT_LABEL } from "~/lib/launch-ask";

type InputFieldsProps = {
  form: AutomationForm;
  errors: FormProblems;
  idOf: (input: string) => string;
};

const PICKED: ReadonlySet<FormControl> = new Set([
  "choice",
  "switch",
  "model",
  "variants",
]);

const NO_STEPS: FlowDetail["steps"] = [];

function OwnFields({
  form: { flow, repo, values, skills, called, keptSecrets, changeValue },
  inputs,
  errors,
  idOf,
  inRow = false,
}: InputFieldsProps & { inputs: FlowInput[]; inRow?: boolean }) {
  return flow === null ? null : (
    <FlowFields
      key={flow.id}
      flow={{ ...flow, inputs }}
      repo={repo}
      values={values}
      errors={errors.inputs}
      skills={skills}
      called={called}
      keptSecrets={keptSecrets}
      inRow={inRow}
      idOf={idOf}
      onChange={changeValue}
      onEdited={() => undefined}
    />
  );
}

function LaunchText({
  form: { flow, read, values, called, changeValue },
  errors,
  idOf,
  inRow = false,
}: InputFieldsProps & { inRow?: boolean }) {
  return (
    <LaunchTextField
      key={flow?.id}
      steps={read?.steps ?? NO_STEPS}
      id={idOf(LAUNCH_TEXT)}
      value={values[LAUNCH_TEXT] ?? ""}
      error={errors.inputs[LAUNCH_TEXT]}
      called={called}
      inRow={inRow}
      onChange={(text) => {
        changeValue(LAUNCH_TEXT, text);
      }}
    />
  );
}

function EventInput({
  input,
  trigger,
  ...props
}: InputFieldsProps & { input: FlowInput; trigger: TriggerForm }) {
  const { form, errors, idOf } = props;
  const { name, description, secret } = input;
  if (!canFill(input)) {
    return (
      <InputRow
        htmlFor={null}
        label={labelOf(input)}
        mark={<NeedMark input={input} />}
      >
        <OwnFields {...props} inputs={[input]} inRow />
        <p className="text-note-muted">
          What the tool finds never fills a {secret ? "secret" : "skill"}.
        </p>
      </InputRow>
    );
  }
  const picks = PICKED.has(controlOf(input));
  return (
    <FilledField
      id={idOf(name)}
      name={name}
      label={labelOf(input)}
      mark={<NeedMark input={input} />}
      about={description}
      trigger={trigger}
      error={errors.inputs[name]}
      picks={picks}
      emptied={
        picks || inputNeedOf(input).kind !== "optional"
          ? null
          : {
              isEmpty: (form.values[name] ?? "") === "",
              onEmpty: () => {
                form.leaveEmpty(name);
              },
            }
      }
    >
      <OwnFields {...props} inputs={[input]} inRow />
    </FilledField>
  );
}

export function InputFields(props: InputFieldsProps) {
  const { form, errors, idOf } = props;
  const { flow } = form;
  const trigger = form.trigger?.ref === null ? null : form.trigger;
  if (flow?.launchAsk === "text") {
    return trigger === null ? (
      <LaunchText {...props} />
    ) : (
      <FilledField
        key={flow.id}
        id={idOf(LAUNCH_TEXT)}
        name={LAUNCH_TEXT}
        label={LAUNCH_TEXT_LABEL}
        mark={
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        }
        about={null}
        trigger={trigger}
        error={errors.inputs[LAUNCH_TEXT]}
      >
        <LaunchText {...props} inRow />
      </FilledField>
    );
  }
  if (flow === null || flow.inputs.length === 0) {
    return null;
  }
  return (
    <div className="rounded-lg border p-4">
      <p className="mb-3 text-note-muted">
        Inputs of <span className="font-mono">{flow.token}</span>
      </p>
      {trigger === null ? (
        <OwnFields {...props} inputs={flow.inputs} />
      ) : (
        <FieldGroup key={flow.id}>
          <div className="divide-y *:py-2.5 *:first:pt-0 *:last:pb-0">
            {flow.inputs.map((input) => (
              <EventInput
                key={input.name}
                {...props}
                input={input}
                trigger={trigger}
              />
            ))}
          </div>
        </FieldGroup>
      )}
      {errors.secrets !== null && (
        <FieldError className="mt-3">{errors.secrets}</FieldError>
      )}
    </div>
  );
}
