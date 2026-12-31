import type { AutomationErrors, FlowEntry, Repo } from "@repo/sdk";

import type { OfferedSkills } from "~/api/skill.queries";
import { flowFaultOf } from "~/features/automations/lib/flow-fault";
import {
  flowErrorOf,
  inputErrorsOf,
  nameErrorOf,
  refusedNameOf,
  refusedTextOf,
  repoErrorOf,
  secretsErrorOf,
} from "~/features/automations/lib/form-errors";
import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import { type FormValues, refusedOf, unmetOf } from "~/lib/flow-form";
import { launchTextErrorOf } from "~/lib/launch-ask";
import { messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import { goneSkillsOf } from "~/lib/skill-picks";

export type FormProblems = {
  name: string | null;
  flow: string | null;
  repo: string | null;
  inputs: FormValues;
  secrets: string | null;
};

type Filled = {
  name: string;
  token: string;
  flow: FlowEntry | null;
  repo: Repo | null;
  refused: AutomationErrors | null;
  missing: boolean;
  inputs: {
    values: FormValues;
    skills: OfferedSkills;
    kept: readonly string[];
    lost: readonly string[];
  };
};

const NOT_REFUSED: AutomationErrors = {
  name: null,
  repo: null,
  flow: null,
  flowProblem: null,
  launchText: null,
  inputs: [],
  secrets: null,
  tool: null,
  cron: null,
};

const NO_PROBLEMS: FormValues = {};

function flowProblemOf(
  { flow, token, missing }: Filled,
  refused: AutomationErrors,
): string | null {
  const said = flowErrorOf(refused, token);
  if (said !== null) {
    return said;
  }
  if (flow === null) {
    return missing
      ? flowErrorOf({ flow: "missing", flowProblem: null }, token)
      : messageOf("AUTOMATION.FLOW_BLANK").text;
  }
  return flowErrorOf(
    { flow: flowFaultOf(flow), flowProblem: flow.problem },
    token,
  );
}

function launchTextProblemOf(
  { launchAsk, token }: FlowEntry,
  { values, refused }: { values: FormValues; refused: AutomationErrors },
): string | null {
  return launchAsk === "text"
    ? (launchTextErrorOf(token, values[LAUNCH_TEXT] ?? "") ??
        refusedTextOf(refused, token))
    : null;
}

function lostSecretsOf(
  { inputs }: FlowEntry,
  { values, lost }: { values: FormValues; lost: readonly string[] },
): FormValues {
  return Object.fromEntries(
    inputs
      .filter(
        ({ name }) => lost.includes(name) && (values[name] ?? "").trim() === "",
      )
      .map(({ name, label }) => [
        name,
        messageOf("AUTOMATION.SECRET_LOST", {
          secret: label ?? name,
          device: THIS_DEVICE.device,
        }).text,
      ]),
  );
}

function inputProblemsOf(
  { flow, inputs: { values, skills, kept, lost } }: Filled,
  refused: AutomationErrors,
): FormValues {
  if (flow === null) {
    return NO_PROBLEMS;
  }
  const problems = {
    ...unmetOf(flow, values),
    ...refusedOf(flow.inputs, values),
    ...goneSkillsOf(flow.inputs, { values, skills }),
  };
  const text = launchTextProblemOf(flow, { values, refused });
  const own = Object.entries(problems).filter(
    ([name]) => !kept.includes(name) || (values[name] ?? "").trim() !== "",
  );
  return {
    ...Object.fromEntries(own),
    ...lostSecretsOf(flow, { values, lost }),
    ...inputErrorsOf(refused, flow),
    ...(text === null ? {} : { [LAUNCH_TEXT]: text }),
  };
}

export function problemsOf(filled: Filled): FormProblems {
  const { name, flow, repo } = filled;
  const refused = filled.refused ?? NOT_REFUSED;
  return {
    name: nameErrorOf(name) ?? refusedNameOf(refused),
    flow: flowProblemOf(filled, refused),
    repo:
      repoErrorOf(refused) ??
      (flow !== null && repo === null
        ? messageOf("AUTOMATION.REPO_BLANK").text
        : null),
    inputs: inputProblemsOf(filled, refused),
    secrets: secretsErrorOf(refused),
  };
}
