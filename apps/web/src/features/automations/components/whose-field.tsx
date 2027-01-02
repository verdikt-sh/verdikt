import { Link } from "@tanstack/react-router";
import { useId } from "react";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { Textarea } from "~/components/ui/textarea";
import { CautionNote } from "~/features/automations/components/caution-note";
import type {
  TriggerDraft,
  TriggerToolRef,
  Whose,
} from "~/features/automations/lib/trigger-draft";
import { toolSearchIn } from "~/lib/tool-ref";

type WhoseFieldProps = {
  peopleId: string;
  tool: TriggerToolRef;
  saysWhoActed: boolean;
  draft: Pick<TriggerDraft, "whose" | "people">;
  error: string | null;
  onChange: (changed: Partial<TriggerDraft>) => void;
};

const WHOSE = [
  { whose: "mine", label: "Only me" },
  { whose: "chosen", label: "People I choose" },
  { whose: "everyone", label: "Everyone" },
] as const satisfies readonly { whose: Whose; label: string }[];

const FROM_ANYONE = "Anyone who can write there gives text to your agent.";

function PeopleField({
  id,
  tool,
  people,
  error,
  onChange,
}: {
  id: string;
  tool: TriggerToolRef;
  people: string;
  error: string | null;
  onChange: (people: string) => void;
}) {
  const invalid = error === null ? undefined : true;
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>Ids of these people</FieldLabel>
      <Textarea
        id={id}
        text="code"
        spellCheck={false}
        autoComplete="off"
        value={people}
        aria-invalid={invalid}
        aria-describedby={`${id}-about${error === null ? "" : ` ${id}-error`}`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription id={`${id}-about`} scale="note">
        One per line, written exactly as the tool gives them. A name does not
        work.{" "}
        <Link
          to="/flows/tools/$"
          params={{ _splat: tool.name }}
          search={toolSearchIn(tool.repoId)}
        >
          Run it from its page
        </Link>{" "}
        to see the id of who did each thing it finds.
      </FieldDescription>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

export function WhoseField({
  peopleId,
  tool,
  saysWhoActed,
  draft: { whose, people },
  error,
  onChange,
}: WhoseFieldProps) {
  const id = useId();
  const name = <span className="font-mono">{tool.name}</span>;
  if (!saysWhoActed) {
    return (
      <Field>
        <FieldLabel id={id} asChild>
          <span>Whose changes count</span>
        </FieldLabel>
        <p className="text-item">Everyone</p>
        <FieldDescription scale="note">
          {name} does not say who made a change, so there is nothing to choose.
        </FieldDescription>
        <CautionNote>{FROM_ANYONE}</CautionNote>
      </Field>
    );
  }
  return (
    <>
      <Field>
        <FieldLabel id={id} asChild>
          <span>Whose changes count</span>
        </FieldLabel>
        <SegmentedControl
          size="label"
          aria-labelledby={id}
          className="max-w-fit"
        >
          {WHOSE.map((one) => (
            <SegmentedControlItem
              key={one.whose}
              type="button"
              size="label"
              aria-current={one.whose === whose ? "page" : undefined}
              onClick={() => {
                onChange({ whose: one.whose });
              }}
            >
              {one.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {whose === "mine" && (
          <FieldDescription scale="note">
            You are the account the key of {name} belongs to. What someone else
            does starts nothing.
          </FieldDescription>
        )}
        {whose === "chosen" && (
          <FieldDescription scale="note">
            What anyone else does starts nothing.
          </FieldDescription>
        )}
        {whose === "everyone" && <CautionNote>{FROM_ANYONE}</CautionNote>}
      </Field>
      {whose === "chosen" && (
        <PeopleField
          id={peopleId}
          tool={tool}
          people={people}
          error={error}
          onChange={(changed) => {
            onChange({ people: changed });
          }}
        />
      )}
    </>
  );
}
