import type { Automation, AutomationPause } from "@repo/sdk";

import { formatNames } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { occurrenceMark } from "~/lib/occurrence-words";
import { THIS_DEVICE } from "~/lib/secret-place";

export type PauseWords = { text: string; action: string };

type PausedAutomation = Pick<Automation, "flow" | "repo" | "enabled"> & {
  pause: AutomationPause;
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
}: Pick<Automation, "enabled" | "pause">): AutomationPause | null {
  return enabled || pause?.reason === "repo-missing" ? pause : null;
}

export function needsUser({
  enabled,
  pause,
  runs,
}: Pick<Automation, "enabled" | "pause" | "runs">): boolean {
  return (
    (enabled && pause !== null) ||
    runs.some((run) => {
      const mark = occurrenceMark(run);
      return mark === "asks" || mark === "failed";
    })
  );
}
