import type { FlowInput, FlowSummary } from "@repo/sdk";
import { type KeyboardEvent, type ReactNode, useId } from "react";

import { useAgent, useAgentModels, useDefaultAgent } from "~/api/agent.queries";
import type { OfferedSkills } from "~/api/skill.queries";
import { ChoiceMenu } from "~/components/choice-menu";
import { PromptInput } from "~/components/flow-fields/prompt-input";
import { SkillPicker } from "~/components/flow-fields/skill-picker";
import { SuggestInput } from "~/components/flow-fields/suggest-input";
import { Button } from "~/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { VariantTable } from "~/components/variant-table";
import type { CalledSkills } from "~/hooks/use-called-skills";
import type { InputSuggestions } from "~/hooks/use-input-suggestions";
import { useVariantRows } from "~/hooks/use-variant-rows";
import { modelChoicesOf, olderModelChoicesOf } from "~/lib/choices";
import {
  controlOf,
  labelOf,
  offersValues,
  pickedOf,
  takesPrompt,
  toggled,
} from "~/lib/flow-form";
import {
  asksValue,
  defaultOf,
  inputNeedOf,
  NEED_LABELS,
} from "~/lib/flow-input";
import { messageOf } from "~/lib/messages";
import { keptRowsOf, listValueOf } from "~/lib/run-again";
import { THIS_DEVICE } from "~/lib/secret-place";

const SWITCH_ON = "true";

const KEPT_SECRET = messageOf("AUTOMATION.SECRET_KEPT", {
  keyring: THIS_DEVICE.keyring,
}).text;

const LINE_BREAKS = /\s*[\r\n]+\s*/gu;

type FlowInputRowProps = {
  id?: string;
  input: FlowInput;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  suggested: InputSuggestions;
  feedsLabel?: boolean;
  skills: OfferedSkills;
  called: CalledSkills;
  flowLevel: FlowSummary["level"];
  kept?: boolean;
  onEdited?: (() => void) | undefined;
  inRow?: boolean;
  note: ReactNode;
};

type ControlProps = Omit<FlowInputRowProps, "id" | "error" | "note"> & {
  id: string;
  described: string;
  invalid: boolean;
};

type SharedProps = {
  id: string;
  value: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
  "aria-required": true | undefined;
};

function ChoiceControl({ input, value, onChange, id, invalid }: ControlProps) {
  if (input.many) {
    const picked = new Set(pickedOf(value));
    return (
      <div id={id} role="group" className="flex flex-wrap gap-2">
        {input.options.map((option) => (
          <Button
            key={option}
            type="button"
            variant="choice-card"
            size="sm"
            aria-pressed={picked.has(option)}
            aria-invalid={invalid || undefined}
            onClick={() => {
              onChange(toggled({ value, option, options: input.options }));
            }}
          >
            {option}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <RadioGroup id={id} value={value} onValueChange={onChange} layout="row">
      {input.options.map((option) => (
        <RadioGroupItem key={option} value={option} variant="chip">
          {option}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}

function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (
    event.key !== "Enter" ||
    event.metaKey ||
    event.ctrlKey ||
    event.nativeEvent.isComposing
  ) {
    return;
  }
  event.preventDefault();
  if (!event.repeat) {
    event.currentTarget.form?.requestSubmit();
  }
}

function VariantsControl({ input, value, onChange, id }: ControlProps) {
  const { table } = useVariantRows({
    start: () => keptRowsOf(input.items ?? [], value),
    budget: input.budget,
    onChange: (rows) => {
      onChange(listValueOf(rows));
    },
  });
  return (
    <div id={id}>
      <VariantTable
        {...table}
        heading="Run"
        note={
          <>
            <span className="font-mono">{input.name}</span> · from the file,
            edit for this run
          </>
        }
        earlier={null}
      />
    </div>
  );
}

function ModelControl({ input, value, onChange, id }: ControlProps) {
  const agent = useDefaultAgent();
  const { data } = useAgentModels(agent);
  const offered = { models: data?.models, agent: useAgent(agent) };
  return (
    <ChoiceMenu
      id={id}
      label={labelOf(input)}
      choices={modelChoicesOf(offered)}
      more={{
        label: "More models",
        choices: olderModelChoicesOf(offered),
      }}
      chosen={value === "" ? null : value}
      placeholder="Choose a model"
      onChoose={onChange}
    />
  );
}

function lineTypeOf(input: FlowInput): "number" | "date" | "url" | "text" {
  const control = controlOf(input);
  return control === "number" || control === "date" || control === "url"
    ? control
    : "text";
}

function LineControl({
  input,
  suggested,
  feedsLabel = false,
  kept = false,
  onEdited,
  onChange,
  shared,
}: ControlProps & { shared: SharedProps }) {
  const line = {
    ...shared,
    variant: controlOf(input) === "code" ? "code" : "default",
    min: input.min ?? undefined,
    max: input.max ?? undefined,
    spellCheck: controlOf(input) === "text",
  } as const;
  if (feedsLabel || offersValues(input)) {
    return (
      <SuggestInput
        {...line}
        type={lineTypeOf(input)}
        onChange={onChange}
        onEdited={onEdited}
        suggested={suggested}
      />
    );
  }
  return (
    <Input
      {...line}
      type={input.secret ? "password" : lineTypeOf(input)}
      placeholder={kept ? KEPT_SECRET : undefined}
      autoComplete="off"
      onKeyUp={onEdited}
      onBlur={onEdited}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

function Control(props: ControlProps) {
  const { input, value, onChange, id, described, invalid } = props;
  const shared: SharedProps = {
    id,
    value,
    "aria-describedby": described === "" ? undefined : described,
    "aria-invalid": invalid || undefined,
    "aria-required": asksValue(input) || undefined,
  };
  const control = controlOf(input);
  if (control === "switch") {
    return (
      <Switch
        id={id}
        aria-describedby={described === "" ? undefined : described}
        checked={value === SWITCH_ON}
        onCheckedChange={(checked) => {
          onChange(String(checked));
        }}
      />
    );
  }
  if (control === "choice") {
    return <ChoiceControl {...props} />;
  }
  if (control === "model") {
    return (
      <div>
        <ModelControl {...props} />
      </div>
    );
  }
  if (control === "skill") {
    return (
      <div>
        <SkillPicker
          id={id}
          label={labelOf(input)}
          aria-describedby={shared["aria-describedby"]}
          aria-invalid={shared["aria-invalid"]}
          value={value}
          skills={props.skills}
          flowLevel={props.flowLevel}
          onChoose={onChange}
        />
      </div>
    );
  }
  if (takesPrompt(input)) {
    return (
      <PromptInput
        {...shared}
        called={props.called}
        placeholder={defaultOf(input) ?? undefined}
        onChange={onChange}
      />
    );
  }
  if (
    control === "text" &&
    props.feedsLabel !== true &&
    !input.suggests &&
    !input.secret
  ) {
    return (
      <Textarea
        {...shared}
        text="body"
        className={
          props.inRow === true ? "min-h-8 resize-y" : "min-h-32 resize-y"
        }
        autoComplete="off"
        onKeyDown={submitOnEnter}
        onChange={(event) => {
          onChange(event.target.value.replace(LINE_BREAKS, " "));
        }}
      />
    );
  }
  return <LineControl {...props} shared={shared} />;
}

export function NeedMark({ input }: { input: FlowInput }) {
  switch (inputNeedOf(input).kind) {
    case "required":
      return (
        <span aria-hidden="true" className="text-destructive">
          *
        </span>
      );
    case "optional":
      return (
        <span className="font-normal text-detail-muted">
          {NEED_LABELS.optional}
        </span>
      );
    case "default":
      return null;
  }
}

export function FlowInputRow({
  id: given,
  error,
  note,
  ...props
}: FlowInputRowProps) {
  const own = useId();
  const id = given ?? own;
  const { input, inRow = false } = props;
  if (controlOf(input) === "variants") {
    return (
      <Field data-invalid={error !== undefined || undefined}>
        <VariantsControl
          {...props}
          id={id}
          described=""
          invalid={error !== undefined}
        />
        {note}
        <FieldError>{error}</FieldError>
      </Field>
    );
  }
  const label = labelOf(input);
  const labelClass = inRow ? "sr-only" : undefined;
  const described = [
    input.description === null ? null : `${id}-about`,
    error === undefined ? null : `${id}-error`,
  ]
    .filter((one) => one !== null)
    .join(" ");
  const control = (
    <Control
      {...props}
      id={id}
      described={described}
      invalid={error !== undefined}
    />
  );
  const about = input.description !== null && (
    <FieldDescription id={`${id}-about`} scale="note">
      {input.description}
    </FieldDescription>
  );
  if (controlOf(input) === "switch") {
    return (
      <Field orientation="horizontal">
        {inRow && control}
        <FieldContent>
          <FieldLabel htmlFor={id} className={labelClass}>
            {label}
          </FieldLabel>
          {about}
        </FieldContent>
        {!inRow && control}
      </Field>
    );
  }
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id} className={labelClass}>
        {label}
        <NeedMark input={input} />
      </FieldLabel>
      {about}
      {control}
      {note}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}
