import { useId } from "react";

import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { TriggerToolChoice } from "~/features/automations/components/trigger-tool-choice";
import { TriggerValues } from "~/features/automations/components/trigger-values";
import { WhoseField } from "~/features/automations/components/whose-field";
import type { TriggerForm } from "~/features/automations/hooks/use-trigger-form";
import type { TriggerProblems } from "~/features/automations/lib/trigger-problems";
import { formatCount } from "~/lib/format";

type TriggerFieldsProps = {
  ids: {
    tool: string;
    people: string;
    valueOf: (input: string) => string;
  };
  form: TriggerForm;
  repoNameOf: (repoId: string | null) => string | null;
  problems: TriggerProblems;
  onRead: () => void;
};

const HOUR = 60;

const RHYTHMS = [1, 5, 15, HOUR] as const;

function rhythmLabel(minutes: number): string {
  if (minutes === 1) {
    return "Every minute";
  }
  return minutes === HOUR
    ? "Every hour"
    : `Every ${formatCount(minutes)} minutes`;
}

function LooksField({
  everyMinutes,
  onChange,
}: {
  everyMinutes: number;
  onChange: (everyMinutes: number) => void;
}) {
  const id = useId();
  const offered = [...new Set([...RHYTHMS, everyMinutes])].toSorted(
    (one, other) => one - other,
  );
  return (
    <Field>
      <FieldLabel htmlFor={id}>Looks</FieldLabel>
      <Select
        value={String(everyMinutes)}
        onValueChange={(value) => {
          onChange(Number(value));
        }}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-describedby={`${id}-about`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {offered.map((minutes) => (
            <SelectItem key={minutes} value={String(minutes)}>
              {rhythmLabel(minutes)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription id={`${id}-about`} scale="note">
        What is already there at the first look starts nothing. Only what comes
        next does.
      </FieldDescription>
    </Field>
  );
}

export function TriggerFields({
  ids,
  form,
  repoNameOf,
  problems,
  onRead,
}: TriggerFieldsProps) {
  const { draft, ref, tool, values, change, changeValue } = form;
  return (
    <>
      <TriggerToolChoice
        id={ids.tool}
        form={form}
        repoNameOf={repoNameOf}
        error={problems.tool}
        onRead={onRead}
      />
      {tool !== null && (
        <TriggerValues
          tool={tool}
          values={values}
          errors={problems.values}
          idOf={ids.valueOf}
          onChange={changeValue}
        />
      )}
      {ref !== null && (
        <>
          <WhoseField
            peopleId={ids.people}
            tool={ref}
            saysWhoActed={tool?.saysWhoActed ?? true}
            draft={draft}
            error={problems.people}
            onChange={change}
          />
          <LooksField
            everyMinutes={draft.everyMinutes}
            onChange={(everyMinutes) => {
              change({ everyMinutes });
            }}
          />
        </>
      )}
    </>
  );
}
