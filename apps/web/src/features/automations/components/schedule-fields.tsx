import type { ScheduleProblem } from "@repo/sdk";
import { useId, useRef } from "react";

import { Field, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { cronErrorOf } from "~/features/automations/lib/form-errors";
import { useNow } from "~/hooks/use-now";
import { momentWords } from "~/lib/moment";
import {
  cronOf,
  pickOf,
  REPEAT_LABELS,
  REPEATS,
  type SchedulePick,
  takesTime,
} from "~/lib/schedule";

type Schedule = { cron: string; at: string; custom: boolean };

type ScheduleFieldsProps = {
  cronId: string;
  schedule: Schedule;
  problem: ScheduleProblem | null;
  next: readonly string[];
  onChange: (schedule: Schedule) => void;
};

function shownPickOf({ cron, at, custom }: Schedule): SchedulePick {
  return custom ? { repeat: "custom", at } : pickOf(cron, at);
}

export function ScheduleFields({
  cronId,
  schedule,
  problem,
  next,
  onChange,
}: ScheduleFieldsProps) {
  const now = useNow();
  const own = useId();
  const cron = useRef<HTMLInputElement>(null);
  const pick = shownPickOf(schedule);
  const saysId = `${own}-says`;
  const change = (changed: SchedulePick): void => {
    onChange({
      cron: cronOf(changed) ?? schedule.cron,
      at: changed.at,
      custom: changed.repeat === "custom",
    });
  };
  return (
    <div className="@container/schedule">
      <div className="flex flex-wrap items-end gap-3">
        <Field className="min-w-40 flex-1">
          <FieldLabel htmlFor={`${own}-repeat`}>Repeat</FieldLabel>
          <Select
            value={pick.repeat}
            onValueChange={(value) => {
              const repeat = REPEATS.find((one) => one === value);
              if (repeat !== undefined) {
                change({ repeat, at: pick.at });
              }
            }}
          >
            <SelectTrigger id={`${own}-repeat`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              position="popper"
              onCloseAutoFocus={(event) => {
                if (schedule.custom) {
                  event.preventDefault();
                  cron.current?.focus();
                }
              }}
            >
              {REPEATS.map((repeat) => (
                <SelectItem key={repeat} value={repeat}>
                  {REPEAT_LABELS[repeat]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {takesTime(pick.repeat) && (
          <Field className="w-28">
            <FieldLabel htmlFor={`${own}-at`}>At</FieldLabel>
            <Input
              id={`${own}-at`}
              type="time"
              value={pick.at}
              onChange={(event) => {
                if (event.target.value !== "") {
                  change({ repeat: pick.repeat, at: event.target.value });
                }
              }}
            />
          </Field>
        )}
        <Field
          className="min-w-40 flex-1"
          data-invalid={problem === null ? undefined : true}
        >
          <FieldLabel htmlFor={cronId}>Cron</FieldLabel>
          <Input
            ref={cron}
            id={cronId}
            variant="code"
            spellCheck={false}
            autoComplete="off"
            maxLength={200}
            aria-invalid={problem === null ? undefined : true}
            aria-describedby={saysId}
            value={schedule.cron}
            onChange={(event) => {
              onChange({
                cron: event.target.value,
                at: pick.at,
                custom: false,
              });
            }}
          />
        </Field>
      </div>
      {problem !== null ? (
        <FieldError id={saysId} className="mt-2">
          {cronErrorOf(problem)}
        </FieldError>
      ) : (
        <p id={saysId} className="mt-2 min-h-4.5 text-note-muted tabular-nums">
          {next.length > 0 &&
            `Next runs: ${next.map((at) => momentWords(new Date(at), now)).join(", ")}`}
        </p>
      )}
    </div>
  );
}
