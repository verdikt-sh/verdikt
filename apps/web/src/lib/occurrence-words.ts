import type { Occurrence } from "@repo/sdk";

import type { AutomationCode } from "~/lib/automation-messages";
import { formatCount, formatCounted, formatNames } from "~/lib/format";
import { type MessageValues, messageOf } from "~/lib/messages";
import { clockOf, isToday, momentDay, momentWords } from "~/lib/moment";
import { THIS_DEVICE } from "~/lib/secret-place";

export type OccurrenceMark = "done" | "failed" | "asks" | "passed" | "working";

type Hold = NonNullable<Occurrence["hold"]>;

const DEVICE = THIS_DEVICE.device;

const COUNTED_AT_MOST = 1000;

const SCRIPT = { one: "script", other: "scripts" };

const MARKS = {
  queued: "passed",
  starting: "working",
  working: "working",
  held: "asks",
  waiting: "asks",
  interrupted: "asks",
  done: "done",
  failed: "failed",
  missed: "passed",
  skipped: "passed",
  canceled: "passed",
} as const satisfies Record<Occurrence["status"], OccurrenceMark>;

const LAST_RUN_WORDS = {
  queued: "queued",
  starting: "starting",
  working: "working",
  waiting: "waits for you",
  interrupted: "interrupted",
  failed: "failed",
  missed: "missed",
  skipped: "skipped",
  canceled: "canceled",
} as const satisfies Record<
  Exclude<Occurrence["status"], "done" | "held">,
  string
>;

const HELD_WORDS = {
  scripts: "needs approval",
  command: "needs a command",
  secret: "needs a secret",
  "sign-in": "needs a sign-in",
  model: "needs a model",
  error: "not started",
} as const satisfies Record<Hold["reason"], string>;

const SKIPPED = {
  "still-working": "RUN.SKIPPED_STILL_WORKING",
  "by-you": "RUN.SKIPPED_BY_YOU",
  replaced: "RUN.SKIPPED_REPLACED",
  paused: "RUN.SKIPPED_PAUSED",
  unfit: "RUN.SKIPPED_UNFIT",
} as const satisfies Record<
  NonNullable<Occurrence["skipReason"]>,
  AutomationCode
>;

function textOf(code: AutomationCode, values?: MessageValues): string {
  return messageOf(code, values).text;
}

function fileNameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function heldText(hold: Occurrence["hold"]): string {
  switch (hold?.reason) {
    case "scripts": {
      const [first] = hold.scripts;
      if (first === undefined || hold.scripts.length > 1) {
        return textOf("RUN.HELD_SCRIPTS", {
          scripts: formatCounted(hold.scripts.length, SCRIPT),
        });
      }
      return textOf(
        first.reason === "changed" ? "RUN.HELD_CHANGED" : "RUN.HELD_NEW",
        { script: fileNameOf(first.script) },
      );
    }
    case "command":
      return textOf("RUN.HELD_COMMAND", {
        command: formatNames(hold.commands),
        device: DEVICE,
      });
    case "secret":
      return textOf("RUN.HELD_SECRET", { secret: formatNames(hold.secrets) });
    case "sign-in":
      return textOf("RUN.HELD_SIGN_IN", { server: formatNames(hold.servers) });
    case "model":
      return textOf("RUN.HELD_MODEL");
    case "error":
      return hold.problem === null
        ? textOf("RUN.HELD")
        : textOf("RUN.HELD_ERROR", { problem: hold.problem });
    case undefined:
      return textOf("RUN.HELD");
  }
}

function skippedText({ skipReason, hold }: Occurrence): string {
  const [script] = hold?.scripts ?? [];
  if (skipReason === "by-you" && script !== undefined) {
    return textOf(
      script.reason === "changed"
        ? "RUN.SKIPPED_BY_YOU_CHANGED"
        : "RUN.SKIPPED_BY_YOU_NEW",
      { script: fileNameOf(script.script) },
    );
  }
  return textOf(skipReason === null ? "RUN.SKIPPED" : SKIPPED[skipReason]);
}

function missedText({ missed, lateReason }: Occurrence): string {
  const count = missed?.count ?? 1;
  const said = formatCount(count);
  const values = {
    count:
      count < COUNTED_AT_MOST
        ? said
        : textOf("RUN.MISSED_AT_LEAST", { count: said }),
    device: DEVICE,
  };
  if (lateReason === null) {
    return textOf(count > 1 ? "RUN.MISSED_MANY" : "RUN.MISSED", values);
  }
  if (lateReason === "asleep") {
    return textOf(
      count > 1 ? "RUN.MISSED_MANY_ASLEEP" : "RUN.MISSED_ASLEEP",
      values,
    );
  }
  return textOf(
    count > 1 ? "RUN.MISSED_MANY_CLOSED" : "RUN.MISSED_CLOSED",
    values,
  );
}

function doneText({ trigger, lateReason, scheduledFor }: Occurrence): string {
  if (lateReason === null || scheduledFor === null) {
    return textOf(trigger === "catch-up" ? "RUN.DONE_LATE" : "RUN.DONE");
  }
  return textOf(
    lateReason === "asleep" ? "RUN.DONE_LATE_ASLEEP" : "RUN.DONE_LATE_CLOSED",
    { device: DEVICE, at: clockOf(new Date(scheduledFor)) },
  );
}

function failedText({ failedStep }: Occurrence): string {
  if (failedStep === null) {
    return textOf("RUN.FAILED");
  }
  const step = formatCount(failedStep.number);
  return failedStep.name === null
    ? textOf("RUN.FAILED_AT", { step })
    : textOf("RUN.FAILED_AT_NAMED", { step, name: failedStep.name });
}

function asSentenceEnd(question: string): string {
  const second = question.charAt(1);
  return second !== "" && second === second.toLowerCase()
    ? `${question.charAt(0).toLowerCase()}${question.slice(1)}`
    : question;
}

function atStep(
  { step, steps }: Occurrence,
  codes: { at: AutomationCode; plain: AutomationCode },
): string {
  return step === null || steps === null
    ? textOf(codes.plain)
    : textOf(codes.at, { step: formatCount(step), steps: formatCount(steps) });
}

export function occurrenceMark({
  status,
}: Pick<Occurrence, "status">): OccurrenceMark {
  return MARKS[status];
}

export function occurrenceText(occurrence: Occurrence): string {
  switch (occurrence.status) {
    case "queued":
      return textOf("RUN.QUEUED");
    case "starting":
      return textOf("RUN.STARTING");
    case "working":
      return atStep(occurrence, { at: "RUN.WORKING_AT", plain: "RUN.WORKING" });
    case "interrupted":
      return atStep(occurrence, {
        at: "RUN.INTERRUPTED_AT",
        plain: "RUN.INTERRUPTED",
      });
    case "waiting":
      return occurrence.question === null
        ? textOf("RUN.WAITS")
        : textOf("RUN.WAITS_FOR", {
            question: asSentenceEnd(occurrence.question),
          });
    case "held":
      return heldText(occurrence.hold);
    case "skipped":
      return skippedText(occurrence);
    case "missed":
      return missedText(occurrence);
    case "done":
      return doneText(occurrence);
    case "failed":
      return failedText(occurrence);
    case "canceled":
      return textOf("RUN.CANCELED");
  }
}

export function lastRunText(occurrence: Occurrence, now: Date): string {
  const at = new Date(occurrence.namedAt);
  const { status, hold } = occurrence;
  if (status === "done") {
    return isToday(at, now) ? momentWords(at, now) : momentDay(at, now);
  }
  const words =
    status === "held"
      ? HELD_WORDS[hold?.reason ?? "error"]
      : LAST_RUN_WORDS[status];
  return `${momentDay(at, now)}, ${words}`;
}
