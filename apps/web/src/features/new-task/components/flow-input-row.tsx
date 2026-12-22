import type { FlowInput } from "@repo/sdk";
import { type ReactNode, useId, useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { ChoiceMenu } from "~/components/choice-menu";
import { Button } from "~/components/ui/button";
import {
  Field,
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
import { modelChoicesOf, olderModelChoicesOf } from "~/lib/choices";
import {
  asksValue,
  defaultOf,
  inputNeedLabel,
  inputNeedOf,
} from "~/lib/flow-input";
import {
  addedRows,
  listedRowsOf,
  listValueOf,
  toggledRows,
  variantColumnsOf,
  type VariantRow,
} from "~/lib/run-again";

const SWITCH_ON = "true";

type FlowInputRowProps = {
  input: FlowInput;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  suggestions: readonly { value: string; label: string }[];
  onAsk: () => void;
  note: ReactNode;
};

type ControlProps = Omit<FlowInputRowProps, "error" | "note"> & {
  id: string;
  described: string;
  invalid: boolean;
};

function ChoiceControl({ input, value, onChange, id }: ControlProps) {
  if (input.many) {
    const picked = new Set(pickedOf(value));
    return (
      <div id={id} role="group" className="flex flex-wrap gap-2">
        {input.options.map((option) => (
          <Button
            key={option}
            variant="choice-card"
            size="sm"
            aria-pressed={picked.has(option)}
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
    <RadioGroup id={id} value={value} onValueChange={onChange}>
      {input.options.map((option) => (
        <RadioGroupItem key={option} value={option} variant="card">
          {option}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}

function VariantsControl({ input, onChange }: ControlProps) {
  const [rows, setRows] = useState(() => listedRowsOf(input.items ?? []));
  const columns = variantColumnsOf(rows);
  const changed = (next: VariantRow[]): void => {
    setRows(next);
    onChange(listValueOf(next));
  };
  return (
    <VariantTable
      columns={columns}
      rows={rows}
      heading="Run"
      note={
        <>
          <span className="font-mono">{input.name}</span> · from the file, edit
          for this run
        </>
      }
      earlier={null}
      onToggle={(at) => {
        changed(toggledRows(rows, at));
      }}
      onAdd={(cells) => {
        changed(addedRows(rows, { columns, cells, budget: input.budget }));
      }}
    />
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

function Control(props: ControlProps) {
  const { input, value, onChange, id, described, invalid, suggestions } = props;
  const listId = `${id}-suggestions`;
  const shared = {
    id,
    value,
    "aria-describedby": described === "" ? undefined : described,
    "aria-invalid": invalid || undefined,
    "aria-required": asksValue(input) || undefined,
  };
  const control = controlOf(input);
  if (control === "switch") {
    return (
      <div>
        <Switch
          id={id}
          aria-describedby={described === "" ? undefined : described}
          checked={value === SWITCH_ON}
          onCheckedChange={(checked) => {
            onChange(String(checked));
          }}
        />
      </div>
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
  if (control === "textarea") {
    return (
      <Textarea
        {...shared}
        text="body"
        placeholder={defaultOf(input) ?? undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    );
  }
  const variant = control === "code" ? "code" : "default";
  return (
    <>
      <Input
        {...shared}
        type={
          control === "number" || control === "date" || control === "url"
            ? control
            : "text"
        }
        variant={variant}
        min={input.min ?? undefined}
        max={input.max ?? undefined}
        list={input.suggests ? listId : undefined}
        autoComplete="off"
        spellCheck={control === "text"}
        onFocus={props.onAsk}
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

export function FlowInputRow({ error, note, ...props }: FlowInputRowProps) {
  const id = useId();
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
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id}>
        {label}
        {asksValue(input) ? (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        ) : (
          <span className="font-normal text-detail-muted">
            {inputNeedLabel(inputNeedOf(input))}
          </span>
        )}
      </FieldLabel>
      {input.description !== null && (
        <FieldDescription id={`${id}-about`}>
          {input.description}
        </FieldDescription>
      )}
      <Control
        {...props}
        id={id}
        described={described}
        invalid={error !== undefined}
      />
      {note}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}
