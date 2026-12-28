import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import type {
  ScriptDiff,
  StartCheck,
  StartFlowTrust,
  StartQuestion,
  StartTool,
  TrustFlowInput,
} from "@repo/sdk";

const MARKS = { same: " ", added: "+", removed: "-" } as const;

export interface ReviewedScript {
  readonly name: string;
  readonly content: string;
  readonly diff: ScriptDiff | null;
}

export type TrustGiven = Required<
  Pick<TrustFlowInput, "questions" | "tools" | "flowTrusts">
>;

export interface TrustAsked {
  readonly questions: readonly StartQuestion[];
  readonly tools: readonly StartTool[];
  readonly covered: readonly StartTool[];
  readonly flowTrusts: readonly StartFlowTrust[];
}

export function diffText({ lines, added, removed }: ScriptDiff): string {
  return [
    ...lines.map(({ change, text }) => `${MARKS[change]} ${text}`),
    `+${String(added)} -${String(removed)}`,
  ].join("\n");
}

export function scriptText({ name, content, diff }: ReviewedScript): string {
  return diff === null
    ? `${name}:\n${content.trimEnd()}\n`
    : `${name}, changed since you trusted it:\n${diffText(diff)}\n`;
}

export function reviewScripts(
  at: Pick<RunnerPlace, "actor" | "say">,
  scripts: readonly ReviewedScript[],
): void {
  if (at.actor.kind !== "person") {
    return;
  }
  for (const script of scripts) {
    at.say(scriptText(script));
  }
}

export function scriptSaid({
  script,
  role,
  level,
}: Pick<StartQuestion, "script" | "role" | "level">): string {
  if (role === "launch") {
    return `${script} (setup script)`;
  }
  return level === "personal" ? `${script} (personal)` : script;
}

export function scriptsAsked(
  questions: readonly StartQuestion[],
): ReviewedScript[] {
  return questions.map(({ content, diff, ...question }) => ({
    name: scriptSaid(question),
    content,
    diff,
  }));
}

export function trustIn({
  questions,
  tools,
  flowTrusts,
}: Pick<StartCheck, "questions" | "tools" | "flowTrusts">): TrustAsked {
  const withFlow = new Set(flowTrusts.flatMap((flow) => flow.tools));
  const asked = tools?.questions ?? [];
  return {
    questions,
    flowTrusts,
    tools: asked.filter(({ name }) => !withFlow.has(name)),
    covered: asked.filter(({ name }) => withFlow.has(name)),
  };
}

export function waitsForTrust({
  questions,
  tools,
  flowTrusts,
}: TrustAsked): boolean {
  return questions.length + tools.length + flowTrusts.length > 0;
}

function toolSaid({ name, secrets, loadsOutside }: StartTool): string {
  return [
    `The tool ${name}`,
    ...(secrets.length === 0
      ? []
      : [`it receives the secrets ${secrets.join(", ")}`]),
    ...(loadsOutside
      ? ["it loads files outside .verdikt/tools, which this does not cover"]
      : []),
  ].join(", ");
}

function flowSaid({ flow, tools }: StartFlowTrust): string {
  return `The flow ${flow}, whose new and changed tools then run without asking: ${tools.join(", ")}`;
}

export function trustReviewed(asked: TrustAsked): ReviewedScript[] {
  return [
    ...scriptsAsked(asked.questions),
    ...[...asked.tools, ...asked.covered].map((tool) => ({
      ...tool,
      name: toolSaid(tool),
    })),
    ...asked.flowTrusts.map((trust) => ({ ...trust, name: flowSaid(trust) })),
  ];
}

export function trustNames({
  questions,
  tools,
  flowTrusts,
}: TrustAsked): string[] {
  return [
    ...questions.map(scriptSaid),
    ...tools.map(({ name }) => `${name} (tool)`),
    ...flowTrusts.map(({ flow }) => `the tools of ${flow}`),
  ];
}

export function trustDetail({
  questions,
  tools,
  flowTrusts,
}: TrustAsked): string | null {
  const lines = [
    ...(questions.length === 0
      ? []
      : [`Scripts: ${questions.map(scriptSaid).join(", ")}`]),
    ...(tools.length === 0
      ? []
      : [`Tools: ${tools.map(({ name }) => name).join(", ")}`]),
    ...flowTrusts.map(
      (trust) =>
        `Tools the flow ${trust.flow} runs by itself: ${trust.tools.join(", ")}`,
    ),
  ];
  return lines.length === 0 ? null : lines.join("\n");
}

export function trustGiven({
  questions,
  tools,
  flowTrusts,
}: TrustAsked): TrustGiven {
  return {
    questions: [...questions],
    tools: tools.map(({ name, fingerprint }) => ({ name, fingerprint })),
    flowTrusts: flowTrusts.map(({ flow, fingerprint }) => ({
      flow,
      fingerprint,
    })),
  };
}

export function scriptsDetail(
  questions: readonly StartQuestion[],
): string | null {
  return questions.length === 0
    ? null
    : `Scripts: ${questions.map(scriptSaid).join(", ")}`;
}

export function untrustHint(repo: string): string {
  return `To stop trusting every script of ${quoted(repo)}: verdikt script revoke ${shellWord(repo)}`;
}

export function untrusted(
  asked: TrustAsked,
  { help, ways = [] }: { help: string; ways?: readonly string[] },
): CommandRefusal {
  const what =
    asked.questions.length === 0
      ? "tools"
      : asked.tools.length + asked.flowTrusts.length === 0
        ? "scripts"
        : "scripts and tools";
  return new CommandRefusal({
    code: "COMMAND.SCRIPTS_NOT_TRUSTED",
    message: [
      `It runs ${what} nobody trusted yet: ${trustNames(asked).join(", ")}.`,
      ...ways,
    ].join("\n"),
    help,
  });
}

const SECRETS_TO_SET: ReadonlySet<string> = new Set(["missing", "limited"]);

export function blockersOf(check: StartCheck): string[] {
  const { refused, missing, missingAgents, secrets, signIns } = check;
  return [
    ...(refused === null ? [] : [refused]),
    ...missingAgents.map(({ label, installCommand }) =>
      installCommand === null
        ? `${label} is not installed.`
        : `${label} is not installed. Install it: ${installCommand}`,
    ),
    ...(missing.length === 0
      ? []
      : [`These commands are not installed: ${missing.join(", ")}.`]),
    ...secrets
      .filter(({ ready }) => !ready)
      .map(({ name, found }) =>
        SECRETS_TO_SET.has(found)
          ? `The secret ${quoted(name)} is missing: verdikt secret set ${name}`
          : `The secret ${quoted(name)} cannot be read.`,
      ),
    ...signIns
      .filter(({ signedIn }) => !signedIn)
      .map(({ server }) =>
        `${quoted(server)} needs a sign-in: verdikt mcp sign-in ${server} ${check.flow ?? ""}`.trimEnd(),
      ),
  ];
}

export function refuseBlocked(check: StartCheck, message: string): void {
  const blockers = blockersOf(check);
  if (blockers.length > 0) {
    throw new CommandRefusal({
      code: "COMMAND.NOT_READY",
      message: [message, ...blockers].join("\n"),
    });
  }
}
