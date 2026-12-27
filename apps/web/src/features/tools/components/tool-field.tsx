import type { ToolInput } from "@repo/sdk";

import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { rangeText } from "~/features/tools/lib/tool-text";

const NOTHING = "nothing-chosen";

type Control = {
  id: string;
  value: string;
  "aria-describedby": string | undefined;
  "aria-required": true | undefined;
};

type ControlProps = {
  control: Control;
  input: ToolInput;
  repoName: string | null;
  onChange: (value: string) => void;
};

type ToolFieldProps = Omit<ControlProps, "control"> & {
  id: string;
  value: string;
};

function ChoiceControl({
  control: { value, ...control },
  input,
  onChange,
}: ControlProps) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        onChange(next === NOTHING ? "" : next);
      }}
    >
      <SelectTrigger {...control} className="w-full">
        <SelectValue placeholder="Pick one" />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {!input.required && <SelectItem value={NOTHING}>None</SelectItem>}
        {input.options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FileControl({ control, repoName, onChange }: ControlProps) {
  return (
    <Input
      {...control}
      variant="path"
      placeholder={`A path in ${repoName ?? "the repository"}`}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

function TextControl({ control, input, onChange }: ControlProps) {
  return (
    <Input
      {...control}
      type="text"
      inputMode={input.type === "number" ? "numeric" : undefined}
      autoComplete="off"
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

const CONTROLS = {
  text: TextControl,
  number: TextControl,
  file: FileControl,
  choice: ChoiceControl,
} as const;

export function ToolField({
  id,
  input,
  value,
  repoName,
  onChange,
}: ToolFieldProps) {
  if (input.type === "switch") {
    const descriptionId = `${id}-description`;
    const field = (
      <Field orientation="horizontal">
        <Switch
          id={id}
          aria-describedby={
            input.description === null ? undefined : descriptionId
          }
          checked={value === "true"}
          onCheckedChange={(checked) => {
            onChange(String(checked));
          }}
        />
        <FieldLabel htmlFor={id}>{input.name}</FieldLabel>
      </Field>
    );
    return input.description === null ? (
      field
    ) : (
      <Field>
        {field}
        <FieldDescription id={descriptionId}>
          {input.description}
        </FieldDescription>
      </Field>
    );
  }
  const noteId = `${id}-note`;
  const notes = [input.description, rangeText(input)].filter(
    (note) => note !== null,
  );
  const ControlOf = CONTROLS[input.type];
  return (
    <Field>
      <FieldLabel htmlFor={id}>
        <span>
          {input.name}
          {input.required && (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          )}
        </span>
      </FieldLabel>
      <ControlOf
        control={{
          id,
          value,
          "aria-describedby": notes.length === 0 ? undefined : noteId,
          "aria-required": input.required ? true : undefined,
        }}
        input={input}
        repoName={repoName}
        onChange={onChange}
      />
      {notes.length > 0 && (
        <FieldDescription id={noteId}>{notes.join(" · ")}</FieldDescription>
      )}
    </Field>
  );
}
