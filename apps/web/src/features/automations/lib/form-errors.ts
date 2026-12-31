import type { AutomationErrors, FlowSummary, ScheduleProblem } from "@repo/sdk";
import { AUTOMATION_NAME_LENGTH } from "@repo/sdk/automation-title";

import type { AutomationCode } from "~/lib/automation-messages";
import { capitalized } from "~/lib/capitalized";
import type { FormValues } from "~/lib/flow-form";
import { labelOf } from "~/lib/flow-form";
import { formatCount } from "~/lib/format";
import { type MessageValues, messageOf } from "~/lib/messages";
import { PROMPT_LIMIT } from "~/lib/prompt-limit";
import { THIS_DEVICE } from "~/lib/secret-place";

type Part = NonNullable<ScheduleProblem["part"]>;

type KnownFlow = Pick<FlowSummary, "token" | "inputs">;

const PARTS = {
  minute: { words: "minute", from: 0, to: 59 },
  hour: { words: "hour", from: 0, to: 23 },
  "day-of-month": { words: "day of the month", from: 1, to: 31 },
  month: { words: "month", from: 1, to: 12 },
  "day-of-week": { words: "day of the week", from: 0, to: 7 },
} as const satisfies Record<Part, { words: string; from: number; to: number }>;

function textOf(code: AutomationCode, values?: MessageValues): string {
  return messageOf(code, values).text;
}

function fieldCountOf(cron: string): number {
  return cron.split(/\s+/u).filter((field) => field !== "").length;
}

export function cronErrorOf({ reason, part, value }: ScheduleProblem): string {
  const quoted = `"${value}"`;
  switch (reason) {
    case "fields":
      return textOf("AUTOMATION.CRON_FIELDS", {
        count: formatCount(fieldCountOf(value)),
      });
    case "nickname":
      return textOf("AUTOMATION.CRON_NICKNAME", { value: quoted });
    case "never":
      return textOf("AUTOMATION.CRON_NEVER");
    case "unreadable":
      return part === null
        ? textOf("AUTOMATION.CRON_UNKNOWN")
        : textOf("AUTOMATION.CRON_UNREADABLE", {
            value: quoted,
            part: PARTS[part].words,
          });
    case "out-of-range":
      return part === null
        ? textOf("AUTOMATION.CRON_UNKNOWN")
        : textOf("AUTOMATION.CRON_OUT_OF_RANGE", {
            value: quoted,
            part: PARTS[part].words,
            from: formatCount(PARTS[part].from),
            to: formatCount(PARTS[part].to),
          });
  }
}

export function refusedNameOf({
  name,
}: Pick<AutomationErrors, "name">): string | null {
  switch (name) {
    case "blank":
      return textOf("AUTOMATION.NAME_BLANK");
    case "too-long":
      return textOf("AUTOMATION.NAME_TOO_LONG", {
        limit: formatCount(AUTOMATION_NAME_LENGTH),
      });
    case null:
      return null;
  }
}

export function nameErrorOf(name: string): string | null {
  const { length } = Array.from(name.trim());
  if (length === 0) {
    return refusedNameOf({ name: "blank" });
  }
  return refusedNameOf({
    name: length > AUTOMATION_NAME_LENGTH ? "too-long" : null,
  });
}

export function flowErrorOf(
  { flow, flowProblem }: Pick<AutomationErrors, "flow" | "flowProblem">,
  token: string,
): string | null {
  switch (flow) {
    case "missing":
      return textOf("AUTOMATION.FLOW_GONE", { flow: token });
    case "on-checkout":
      return textOf("AUTOMATION.FLOW_CHECKOUT", { flow: token });
    case "broken":
      return textOf("AUTOMATION.FLOW_REFUSED", {
        flow: token,
        problem: flowProblem ?? "its file cannot be read.",
      });
    case null:
      return null;
  }
}

export function refusedTextOf(
  { launchText }: Pick<AutomationErrors, "launchText">,
  token: string,
): string | null {
  switch (launchText) {
    case "missing":
      return messageOf("FLOW_FORM.TEXT_MISSING", { flow: token }).text;
    case "too-long":
      return messageOf("FLOW_FORM.TOO_LONG", { limit: PROMPT_LIMIT }).text;
    case null:
      return null;
  }
}

export function repoErrorOf({
  repo,
}: Pick<AutomationErrors, "repo">): string | null {
  return repo === null
    ? null
    : textOf("AUTOMATION.REPO_GONE", { device: THIS_DEVICE.device });
}

export function secretsErrorOf({
  secrets,
}: Pick<AutomationErrors, "secrets">): string | null {
  return secrets === null
    ? null
    : textOf("AUTOMATION.SECRETS_NOT_KEPT", {
        keyring: capitalized(THIS_DEVICE.keyring),
      });
}

function inputErrorOf(
  kind: Exclude<AutomationErrors["inputs"][number]["kind"], "unknown">,
  { flow, input }: { flow: string; input: string },
): string {
  switch (kind) {
    case "missing":
      return messageOf("FLOW_FORM.MISSING", { flow, input }).text;
    case "not-for-events":
      return textOf("AUTOMATION.INPUT_NOT_FOR_EVENTS", { input });
    case "invalid":
      return textOf("AUTOMATION.INPUT_REFUSED", { flow });
  }
}

export function inputErrorsOf(
  { inputs }: Pick<AutomationErrors, "inputs">,
  flow: KnownFlow,
): FormValues {
  return Object.fromEntries(
    inputs.flatMap(({ name, kind }) => {
      const input = flow.inputs.find((one) => one.name === name);
      if (input === undefined || kind === "unknown") {
        return [];
      }
      return [
        [name, inputErrorOf(kind, { flow: flow.token, input: labelOf(input) })],
      ];
    }),
  );
}
