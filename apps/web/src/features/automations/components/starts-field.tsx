import { Clock, FileTerminal } from "lucide-react";
import { useId } from "react";

import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { CautionNote } from "~/features/automations/components/caution-note";
import type { AutomationDraft } from "~/features/automations/stores/automation-drafts";
import { MESSAGES } from "~/lib/messages";

type StartsBy = AutomationDraft["startsBy"];

const STARTS = [
  { by: "schedule", label: "On a schedule", Icon: Clock },
  { by: "tool", label: "From a tool", Icon: FileTerminal },
] as const satisfies readonly {
  by: StartsBy;
  label: string;
  Icon: typeof Clock;
}[];

const ABOUT = {
  schedule: "At the times you choose, while Verdikt is open.",
  tool: "A script looks somewhere else, and each new thing it finds starts a run.",
} as const satisfies Record<StartsBy, string>;

export function StartsField({
  by,
  unknown,
  onChange,
}: {
  by: StartsBy;
  unknown: boolean;
  onChange: (by: StartsBy) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel id={id} asChild>
        <span>Starts</span>
      </FieldLabel>
      <SegmentedControl
        size="label"
        aria-labelledby={id}
        aria-describedby={`${id}-about`}
        className="max-w-fit"
      >
        {STARTS.map(({ by: one, label, Icon }) => (
          <SegmentedControlItem
            key={one}
            type="button"
            size="label"
            aria-current={one === by ? "page" : undefined}
            onClick={() => {
              onChange(one);
            }}
          >
            <Icon aria-hidden="true" className="mr-1.5 size-3.5" />
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <FieldDescription id={`${id}-about`} scale="note">
        {ABOUT[by]}
      </FieldDescription>
      {unknown && (
        <CautionNote>
          {`${MESSAGES["TRIGGER.UNKNOWN"].text}. Saving replaces it with what you choose here.`}
        </CautionNote>
      )}
    </Field>
  );
}
