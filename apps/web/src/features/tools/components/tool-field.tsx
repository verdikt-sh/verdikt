import type { ToolInput } from "@repo/sdk";

import { ErrorLine } from "~/components/error-line";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { FilePicker } from "~/features/tools/components/file-picker";
import { rangeText } from "~/features/tools/lib/tool-text";
import { formatNames } from "~/lib/format";

const NOTHING = "nothing-chosen";

type FieldRepo = { id: string; name: string };

type Control = {
  id: string;
  value: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
  "aria-required": true | undefined;
};

type ControlProps = {
  control: Control;
  input: ToolInput;
  repo: FieldRepo | null;
  onChange: (value: string) => void;
};

type ToolFieldProps = Omit<ControlProps, "control"> & {
  id: string;
  value: string;
  leftEmpty: boolean;
  error: string | null;
};

const ONE_PER_LINE = "One per line";

const LEFT_EMPTY = "Left empty: it held a secret, which Verdikt does not keep";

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

function FileControl({ control, repo, onChange }: ControlProps) {
  if (repo === null) {
    return (
      <Input
        {...control}
        variant="path"
        placeholder="The path of a file"
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    );
  }
  return (
    <InputGroup>
      <InputGroupInput
        {...control}
        variant="path"
        placeholder={`A path in ${repo.name}`}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <InputGroupAddon align="inline-end">
        <FilePicker repoId={repo.id} onPick={onChange} />
      </InputGroupAddon>
    </InputGroup>
  );
}

function ManyControl({ control, onChange }: ControlProps) {
  return (
    <Textarea
      {...control}
      spellCheck={false}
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

function notesOf(input: ToolInput): string[] {
  return [
    input.description,
    rangeText(input),
    input.many ? ONE_PER_LINE : null,
    input.many && input.type === "choice" ? formatNames(input.options) : null,
  ].filter((note) => note !== null);
}

export function ArgumentsField({
  id,
  value,
  leftEmpty,
  onChange,
}: {
  id: string;
  value: string;
  leftEmpty: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Arguments</FieldLabel>
      <Textarea
        id={id}
        text="code"
        spellCheck={false}
        aria-describedby={`${id}-note`}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription id={`${id}-note`}>
        {leftEmpty
          ? LEFT_EMPTY
          : `${ONE_PER_LINE}, in the order the script reads them`}
      </FieldDescription>
    </Field>
  );
}

export function ToolField({
  id,
  input,
  value,
  leftEmpty,
  error,
  repo,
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
  const notes = leftEmpty ? [LEFT_EMPTY] : notesOf(input);
  const ControlOf = input.many ? ManyControl : CONTROLS[input.type];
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
          "aria-invalid": error === null ? undefined : true,
          "aria-describedby":
            error === null && notes.length === 0 ? undefined : noteId,
          "aria-required": input.required ? true : undefined,
        }}
        input={input}
        repo={repo}
        onChange={onChange}
      />
      {error !== null && <ErrorLine id={noteId} text={error} />}
      {error === null && notes.length > 0 && (
        <FieldDescription id={noteId}>{notes.join(" · ")}</FieldDescription>
      )}
    </Field>
  );
}
