import type { FlowInput } from "@repo/sdk";
import { type KeyboardEvent, type ReactNode, useId } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { ChoiceMenu } from "~/components/choice-menu";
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
import {
  controlOf,
  labelOf,
  pickedOf,
  toggled,
} from "~/features/new-task/lib/flow-form";
import { useVariantRows } from "~/hooks/use-variant-rows";
import { modelChoicesOf, olderModelChoicesOf } from "~/lib/choices";
import {
  asksValue,
  defaultOf,
  inputNeedOf,
  NEED_LABELS,
} from "~/lib/flow-input";
import { keptRowsOf, listValueOf } from "~/lib/run-again";

const SWITCH_ON = "true";

const LINE_BREAKS = /\s*[\r\n]+\s*/gu;

type FlowInputRowProps = {
  id?: string;
  input: FlowInput;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  suggestions: readonly { value: string; label: string }[];
  onAsk: () => void;
  onEdited?: (() => void) | undefined;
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
  const models = useClaudeModels();
  return (
    <ChoiceMenu
      id={id}
      label={labelOf(input)}
      choices={modelChoicesOf(models.data?.models)}
      more={{
        label: "More models",
        choices: olderModelChoicesOf(models.data?.models),
      }}
      chosen={value === "" ? null : value}
      placeholder="Choose a model"
      onChoose={onChange}
    />
  );
}

function lineTypeOf(
  input: FlowInput,
): "password" | "number" | "date" | "url" | "text" {
  if (input.secret) {
    return "password";
  }
  const control = controlOf(input);
  return control === "number" || control === "date" || control === "url"
    ? control
    : "text";
}

function LineControl({
  input,
  suggestions,
  onAsk,
  onEdited,
  onChange,
  shared,
}: ControlProps & { shared: SharedProps }) {
  const listId = `${shared.id}-suggestions`;
  const variant = controlOf(input) === "code" ? "code" : "default";
  return (
    <>
      <Input
        {...shared}
        type={lineTypeOf(input)}
        variant={variant}
        min={input.min ?? undefined}
        max={input.max ?? undefined}
        list={input.suggests ? listId : undefined}
        autoComplete="off"
        spellCheck={controlOf(input) === "text"}
        onFocus={onAsk}
        onKeyUp={onEdited}
        onBlur={onEdited}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {input.suggests && (
        <datalist id={listId}>
          {suggestions.map((suggestion) => (
            <option key={suggestion.value} value={suggestion.value}>
              {suggestion.label}
            </option>
          ))}
        </datalist>
      )}
    </>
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
  if (control === "textarea" && !input.secret) {
    return (
      <Textarea
        {...shared}
        text="body"
        className="min-h-32 resize-y"
        placeholder={defaultOf(input) ?? undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    );
  }
  if (control === "text" && !input.suggests && !input.secret) {
    return (
      <Textarea
        {...shared}
        text="body"
        className="min-h-32 resize-y"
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

function NeedMark({ input }: { input: FlowInput }) {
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
  const { input } = props;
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
        <FieldContent>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {about}
        </FieldContent>
        {control}
      </Field>
    );
  }
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id}>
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
