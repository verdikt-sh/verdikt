import type { Automation, AutomationPause, TriggerStop } from "@repo/sdk";

import { formatCount, formatNames } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { occurrenceMark } from "~/lib/occurrence-words";
import { THIS_DEVICE } from "~/lib/secret-place";

export type PauseWords = { text: string; action: string };

type PausedAutomation = Pick<Automation, "flow" | "repo" | "enabled"> & {
  pause: AutomationPause;
};

const STOPPED = {
  "key-refused": "STOPPED.KEY_REFUSED",
  "secret-missing": "STOPPED.SECRET_MISSING",
  "tool-missing": "STOPPED.TOOL_MISSING",
  "tool-changed": "STOPPED.TOOL_CHANGED",
  "tool-untrusted": "STOPPED.TOOL_UNTRUSTED",
  burst: "STOPPED.BURST",
  "too-many-runs": "STOPPED.TOO_MANY_RUNS",
} as const satisfies Record<TriggerStop["reason"], string>;

const NO_SECRETS: readonly string[] = [];

const REPO_MISSING: AutomationPause = {
  reason: "repo-missing",
  inputs: [],
  problem: null,
};

export function flowTokenOf({ name }: { name: string }): string {
  return `/${name}`;
}

function inputNamesOf({ inputs }: AutomationPause): string {
  return formatNames(inputs.map(({ name, label }) => label ?? name));
}

export function pauseNeed({ pause, flow, repo }: PausedAutomation): string {
  switch (pause.reason) {
    case "input-missing":
      return `Needs ${inputNamesOf(pause)}`;
    case "launch-text-missing":
      return "Needs a text";
    case "repo-missing":
      return `Needs ${repo.name}`;
    case "flow-missing":
      return `Needs ${flowTokenOf(flow)}`;
    case "flow-broken":
      return "Flow is broken";
    case "flow-on-checkout":
      return "Needs another flow";
  }
}

function inputPauseWords({ pause, flow }: PausedAutomation): PauseWords {
  const values = { flow: flowTokenOf(flow), inputs: inputNamesOf(pause) };
  const kinds = new Set(pause.inputs.map(({ kind }) => kind));
  if (kinds.size === 1 && kinds.has("unknown")) {
    return messageOf("AUTOMATION.DROPPED_INPUT", values);
  }
  if (kinds.size === 1 && kinds.has("invalid")) {
    return messageOf("AUTOMATION.REFUSES_INPUT", values);
  }
  return messageOf(
    pause.inputs.length === 1
      ? "AUTOMATION.ASKS_INPUT"
      : "AUTOMATION.ASKS_INPUTS",
    values,
  );
}

export function pauseWords(automation: PausedAutomation): PauseWords {
  const { pause, repo, enabled } = automation;
  const flow = flowTokenOf(automation.flow);
  switch (pause.reason) {
    case "input-missing":
      return inputPauseWords(automation);
    case "launch-text-missing":
      return messageOf("AUTOMATION.ASKS_TEXT", { flow });
    case "repo-missing":
      return messageOf(
        enabled ? "AUTOMATION.REPO_MISSING" : "AUTOMATION.REPO_MISSING_OFF",
        { repo: repo.name, device: THIS_DEVICE.device },
      );
    case "flow-missing":
      return messageOf("AUTOMATION.FLOW_MISSING", { flow, repo: repo.name });
    case "flow-broken":
      return messageOf("AUTOMATION.FLOW_BROKEN", {
        flow,
        problem: (pause.problem ?? "its file cannot be read").replace(
          /\.$/u,
          "",
        ),
      });
    case "flow-on-checkout":
      return messageOf("AUTOMATION.FLOW_ON_CHECKOUT", { flow });
  }
}

export function shownPauseOf({
  enabled,
  pause,
  repoMissing,
}: Pick<
  Automation,
  "enabled" | "pause" | "repoMissing"
>): AutomationPause | null {
  if (repoMissing) {
    return REPO_MISSING;
  }
  return enabled ? pause : null;
}

export function stopOf({
  enabled,
  repoMissing,
  reading,
}: Pick<
  Automation,
  "enabled" | "repoMissing" | "reading"
>): TriggerStop | null {
  return enabled && !repoMissing ? (reading?.stop ?? null) : null;
}

export function stopWords(
  automation: Pick<Automation, "enabled" | "repoMissing" | "reading">,
): string | null {
  const stop = stopOf(automation);
  if (stop === null) {
    return null;
  }
  const count = formatCount(automation.reading?.asked ?? 0);
  return messageOf("MARK.STOPPED", {
    reason: messageOf(STOPPED[stop.reason], { count }).text,
  }).text;
}

export function secretsToType({
  enabled,
  repoMissing,
  missingSecrets,
}: Pick<
  Automation,
  "enabled" | "repoMissing" | "missingSecrets"
>): readonly string[] {
  return enabled || repoMissing ? NO_SECRETS : missingSecrets;
}

export function needOf(automation: Automation): string | null {
  const pause = shownPauseOf(automation);
  if (pause !== null) {
    return pauseNeed({ ...automation, pause });
  }
  const { length } = secretsToType(automation);
  if (length === 0) {
    return null;
  }
  return length === 1 ? "Needs a secret" : `Needs ${length} secrets`;
}

export function needsUser(
  automation: Pick<
    Automation,
    "enabled" | "pause" | "repoMissing" | "reading" | "runs"
  >,
): boolean {
  return (
    (automation.enabled && shownPauseOf(automation) !== null) ||
    stopOf(automation) !== null ||
    automation.runs.some((run) => {
      const mark = occurrenceMark(run);
      return mark === "asks" || mark === "failed";
    })
  );
}
