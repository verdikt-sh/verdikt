import { quoted, shellWord } from "@repo/host/command/command-text";
import type {
  Automation,
  AutomationErrors,
  AutomationPause,
  AutomationStart,
  Occurrence,
  OccurrenceHold,
  ScheduleProblem,
  TriggerFailure,
  TriggerReading,
  TriggerStop,
} from "@repo/sdk";
import { AUTOMATION_NAME_LENGTH } from "@repo/sdk/automation-title";
import { PROMPT_MAX_LENGTH } from "@repo/sdk/task-title";

type Cron = Pick<ScheduleProblem, "reason" | "part" | "value">;

const TWO_DIGITS = 2;
const CRON_EXAMPLE = "Write 5 fields, such as 0 8 * * 1-5.";

const LATE = {
  asleep: "the computer was asleep",
  closed: "Verdikt was closed",
};

const SKIPPED: Readonly<Record<NonNullable<Occurrence["skipReason"]>, string>> =
  {
    "still-working": "skipped: the run before it was still working",
    "by-you": "skipped by you",
    replaced: "skipped: a newer run took its place",
    paused: "skipped: the automation was paused",
    unfit: "skipped: what the tool found does not fit the flow",
  };

const RANGES: Readonly<
  Record<NonNullable<ScheduleProblem["part"]>, readonly [string, string]>
> = {
  minute: ["minute", "0 to 59"],
  hour: ["hour", "0 to 23"],
  "day-of-month": ["day of the month", "1 to 31"],
  month: ["month", "1 to 12"],
  "day-of-week": ["day of the week", "0 to 7"],
};

function padded(value: number): string {
  return String(value).padStart(TWO_DIGITS, "0");
}

export function momentText(instant: string): string {
  const at = new Date(instant);
  const day = [at.getFullYear(), at.getMonth() + 1, at.getDate()]
    .map(padded)
    .join("-");
  return `${day} ${padded(at.getHours())}:${padded(at.getMinutes())}`;
}

const HELD: Readonly<
  Record<OccurrenceHold["reason"], (hold: OccurrenceHold) => string>
> = {
  scripts: ({ scripts }) =>
    `scripts to trust: ${scripts.map(({ script }) => script).join(", ")}`,
  command: ({ commands }) => `not installed: ${commands.join(", ")}`,
  secret: ({ secrets }) => `secrets it cannot read: ${secrets.join(", ")}`,
  "sign-in": ({ servers }) => `sign-in needed: ${servers.join(", ")}`,
  model: () => "the model you use is no longer offered",
  error: ({ problem }) => problem ?? "it could not start",
};

export function holdText(hold: OccurrenceHold): string {
  return HELD[hold.reason](hold);
}

function atStep({ step, steps }: Occurrence): string {
  return step === null || steps === null
    ? ""
    : `, step ${String(step)} of ${String(steps)}`;
}

function missedText({ missed, lateReason }: Occurrence): string {
  const count = missed?.count ?? 1;
  return [
    count === 1 ? "missed" : `missed ${String(count)} runs`,
    ...(lateReason === null ? [] : [LATE[lateReason]]),
  ].join(": ");
}

function failedText({ failedStep }: Occurrence): string {
  if (failedStep === null) {
    return "failed";
  }
  const { number, name } = failedStep;
  return `failed at step ${String(number)}${name === null ? "" : `, ${name}`}`;
}

const BECAME: Readonly<
  Record<Occurrence["status"], (run: Occurrence) => string>
> = {
  queued: () => "queued, it waits its turn",
  starting: () => "starting",
  working: (run) => `working${atStep(run)}`,
  interrupted: (run) => `interrupted${atStep(run)}`,
  waiting: ({ question }) =>
    question === null ? "needs you" : `needs you: ${question}`,
  held: ({ hold }) =>
    `not started, ${hold === null ? "it waits for you" : holdText(hold)}`,
  missed: missedText,
  skipped: ({ skipReason }) =>
    skipReason === null ? "skipped" : SKIPPED[skipReason],
  failed: failedText,
  done: () => "done",
  canceled: () => "canceled",
};

export function occurrenceText(run: Occurrence): string {
  return BECAME[run.status](run);
}

interface PauseSaid {
  readonly pause: AutomationPause;
  readonly flow: string;
  readonly repo: string;
  readonly change: string;
}

function inputsAsked({ inputs }: AutomationPause): string {
  return inputs
    .map(({ name, kind }) =>
      kind === "unknown" ? `--input ${name}=` : `--input ${name}=<value>`,
    )
    .join(" ");
}

const PAUSED: Readonly<
  Record<AutomationPause["reason"], (said: PauseSaid) => string>
> = {
  "flow-missing": ({ flow, repo, change }) =>
    `the flow ${flow} is no longer in ${repo}. Give another one: ${change} --flow <flow>`,
  "flow-broken": ({ flow, pause: { problem } }) =>
    `the flow ${flow} cannot start: ${problem ?? "its file cannot be read"}`,
  "flow-on-checkout": ({ flow, change }) =>
    `the flow ${flow} works on your checkout, so it cannot start by itself. Give another one: ${change} --flow <flow>`,
  "input-missing": ({ flow, pause, change }) =>
    `the flow ${flow} takes other inputs: ${change} ${inputsAsked(pause)}`,
  "launch-text-missing": ({ flow, change }) =>
    `the flow ${flow} asks what to work on: ${change} --text <text>`,
  "repo-missing": ({ repo }) =>
    `the repo ${repo} is not on this device: verdikt repo add`,
};

function pauseSaid(
  pause: AutomationPause,
  { name, flow, repo }: Automation,
): string {
  return PAUSED[pause.reason]({
    pause,
    flow: quoted(flow.name),
    repo: quoted(repo.name),
    change: `verdikt automation change ${shellWord(name)}`,
  });
}

export function pauseText(automation: Automation): string | null {
  const { enabled, pause, repoMissing } = automation;
  if (repoMissing) {
    return pauseSaid(
      { reason: "repo-missing", inputs: [], problem: null },
      automation,
    );
  }
  return enabled && pause !== null ? pauseSaid(pause, automation) : null;
}

interface StopSaid {
  readonly tool: string;
  readonly word: string;
  readonly problem: string | null;
  readonly asked: number;
}

const STOPPED: Readonly<
  Record<TriggerStop["reason"], (said: StopSaid) => string>
> = {
  "key-refused": ({ tool, word }) =>
    `the key of the tool ${tool} was refused. Change it: verdikt secret set <name>, then: verdikt automation resume ${word}`,
  "tool-missing": ({ tool, word }) =>
    `the tool ${tool} is no longer one of your tools that start automations. Put it back, then: verdikt automation resume ${word}`,
  "tool-changed": ({ tool, word }) =>
    `the tool ${tool} changed since you trusted it: verdikt automation approve ${word}`,
  "tool-untrusted": ({ tool, word }) =>
    `nobody trusted the tool ${tool} yet: verdikt automation approve ${word}`,
  "secret-missing": ({ tool, word, problem }) =>
    `${problem ?? `the tool ${tool} lacks a secret.`} Set it: verdikt secret set <name>, then: verdikt automation resume ${word}`,
  burst: ({ tool, word, asked }) =>
    `the tool ${tool} found ${String(asked)} new events at once and none was started. Start them or not: verdikt automation resume ${word} --start all, or --start none`,
  "too-many-runs": ({ word }) =>
    `it started 20 runs in one hour, so the next ones wait. Go on: verdikt automation resume ${word}`,
};

const FAILED: Readonly<
  Record<TriggerFailure["reason"], (tool: string) => string>
> = {
  offline: () => "this device has no network",
  down: (tool) => `the tool ${tool} gets no answer from its service`,
  broken: (tool) => `the tool ${tool} does not work`,
};

function toolOf({ starts }: Automation): string | null {
  return starts.kind === "tool" ? quoted(starts.tool.name) : null;
}

export function stopText(automation: Automation): string | null {
  const { name, reading } = automation;
  const stop = reading?.stop ?? null;
  const tool = toolOf(automation);
  return stop === null || tool === null
    ? null
    : STOPPED[stop.reason]({
        tool,
        word: shellWord(name),
        problem: stop.problem,
        asked: reading?.asked ?? 0,
      });
}

export function failureText(automation: Automation): string | null {
  const failure = automation.reading?.failure ?? null;
  const tool = toolOf(automation);
  return failure === null || tool === null
    ? null
    : `since ${momentText(failure.since)}, ${FAILED[failure.reason](tool)}${failure.problem === null ? "" : `: ${failure.problem}`}`;
}

export function nextText({ nextRunAt, reading }: Automation): string | null {
  const lookAt = reading?.nextLookAt ?? null;
  return nextRunAt !== null
    ? momentText(nextRunAt)
    : lookAt === null
      ? null
      : `look ${momentText(lookAt)}`;
}

export function queuedText(reading: TriggerReading | null): string | null {
  const queued = reading?.queued ?? 0;
  return queued === 0 ? null : String(queued);
}

export function stateText(automation: Automation): string {
  if (!automation.runsHere) {
    return "runs on another computer";
  }
  if (!automation.enabled) {
    return "off";
  }
  if (pauseText(automation) !== null) {
    return "paused";
  }
  return stopText(automation) === null ? "on" : "stopped";
}

export function startText(starts: AutomationStart): string {
  return starts.kind === "schedule"
    ? starts.cron
    : `the tool ${starts.tool.name}`;
}

function fieldText({ part, value }: Cron): string {
  if (part === null) {
    return `This cron cannot be read. ${CRON_EXAMPLE}`;
  }
  const [said, range] = RANGES[part];
  return `"${value}" is not a valid ${said}: it goes from ${range}.`;
}

const CRON_PROBLEMS: Readonly<
  Record<ScheduleProblem["reason"], (cron: Cron) => string>
> = {
  fields: () => `A cron has 5 fields. ${CRON_EXAMPLE}`,
  nickname: ({ value }) => `"${value}" is not taken. ${CRON_EXAMPLE}`,
  never: () => "This schedule never runs.",
  unreadable: fieldText,
  "out-of-range": fieldText,
};

export function scheduleProblemText(cron: Cron): string {
  return CRON_PROBLEMS[cron.reason](cron);
}

export function errorTexts(
  {
    name,
    repo,
    flow,
    flowProblem,
    launchText,
    inputs,
    secrets,
    tool,
    cron,
  }: AutomationErrors,
  token: string,
): string[] {
  const flows = {
    missing: `The flow ${token} is not there.`,
    broken: `The flow ${token} cannot start: ${flowProblem ?? "its file cannot be read."}`,
    "on-checkout": `The flow ${token} works on your checkout, so it cannot start by itself.`,
  };
  const faults = {
    missing: (input: string) => `It needs --input ${input}=<value>.`,
    invalid: (input: string) =>
      `The flow ${token} does not take this value of "${input}".`,
    unknown: (input: string) => `The flow ${token} has no input "${input}".`,
    "not-for-events": (input: string) =>
      `An event cannot fill "${input}": it is a secret or a skill.`,
  };
  return [
    ...(name === null
      ? []
      : [
          name === "blank"
            ? "Give the automation a name."
            : `A name holds ${String(AUTOMATION_NAME_LENGTH)} characters at most.`,
        ]),
    ...(repo === null ? [] : ["The repo is not on this device any more."]),
    ...(flow === null ? [] : [flows[flow]]),
    ...(launchText === null
      ? []
      : [
          launchText === "missing"
            ? `The flow ${token} asks what to work on: add --text <text>.`
            : `The text holds ${String(PROMPT_MAX_LENGTH)} characters at most.`,
        ]),
    ...inputs.map((input) => faults[input.kind](input.name)),
    ...(secrets === null
      ? []
      : [
          "The keychain did not keep the secret inputs. Unlock it, then try again.",
        ]),
    ...(tool === null
      ? []
      : ["Only a personal tool can start an automation for now."]),
    ...(cron === null ? [] : [scheduleProblemText(cron)]),
  ];
}
