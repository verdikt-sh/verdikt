import type { Repo, ToolLevel } from "@repo/sdk";
import { useId } from "react";

import { ErrorLine } from "~/components/error-line";
import { FieldRow } from "~/components/field-row";
import { Checkbox } from "~/components/ui/checkbox";
import { FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  NEW_TOOL_NAME_MAX_LENGTH,
  type NewToolNameProblem,
} from "~/features/tools/lib/new-tool-name";
import { MESSAGES } from "~/lib/messages";

const FOLDERS = {
  project: ".verdikt/tools/",
  personal: "~/.verdikt/tools/",
} as const satisfies Record<ToolLevel, string>;

const LEVELS = ["project", "personal"] as const;

export function ToolPlaceField({
  level,
  repo,
  onLevel,
}: {
  level: ToolLevel;
  repo: Repo | null;
  onLevel: (level: ToolLevel) => void;
}) {
  const id = useId();
  return (
    <FieldRow label="Where" labelId={id}>
      <SegmentedControl size="label" aria-labelledby={id}>
        {LEVELS.map((each) => (
          <SegmentedControlItem
            key={each}
            type="button"
            size="label"
            aria-current={each === level ? "page" : undefined}
            onClick={() => {
              onLevel(each);
            }}
          >
            {each === "personal" ? "Personal" : (repo?.name ?? "A repository")}
            <span className="ml-1.5 hidden text-detail-muted @xs:inline">
              {FOLDERS[each]}
            </span>
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </FieldRow>
  );
}

export function ToolNameField({
  name,
  example,
  problem,
  onName,
}: {
  name: string;
  example: string;
  problem: NewToolNameProblem | null;
  onName: (name: string) => void;
}) {
  const id = useId();
  const noteId = useId();
  return (
    <>
      <FieldRow label="Name" labelId={id}>
        <div className="w-64 font-mono">
          <Input
            aria-labelledby={id}
            aria-describedby={noteId}
            aria-invalid={problem !== null || undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={NEW_TOOL_NAME_MAX_LENGTH}
            placeholder={example}
            value={name}
            onChange={(event) => {
              onName(event.target.value);
            }}
          />
        </div>
        {problem === null && (
          <span id={noteId} className="text-note-muted">
            A folder, then a name
          </span>
        )}
      </FieldRow>
      {problem !== null && (
        <div className="pl-28">
          <ErrorLine
            id={noteId}
            text={`${MESSAGES[problem].text}. ${MESSAGES[problem].detail}`}
          />
        </div>
      )}
    </>
  );
}

export function ToolUseField({
  notifier,
  onNotifier,
}: {
  notifier: boolean;
  onNotifier: (notifier: boolean) => void;
}) {
  const id = useId();
  return (
    <FieldRow label="Used for" labelId={id}>
      <div className="flex min-w-0 items-center gap-2">
        <Checkbox
          id={`${id}-notifier`}
          tone="neutral"
          checked={notifier}
          onCheckedChange={(checked) => {
            onNotifier(checked === true);
          }}
        />
        <FieldLabel htmlFor={`${id}-notifier`} tone="item">
          Receiving Verdikt’s notifications
        </FieldLabel>
      </div>
    </FieldRow>
  );
}
