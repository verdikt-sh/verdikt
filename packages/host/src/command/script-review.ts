import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import type { ScriptDiff, StartCheck, StartQuestion } from "@repo/sdk";

const MARKS = { same: " ", added: "+", removed: "-" } as const;

export interface ReviewedScript {
  readonly name: string;
  readonly content: string;
  readonly diff: ScriptDiff | null;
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
  questions: readonly StartQuestion[],
  trustWith: string,
): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.SCRIPTS_NOT_TRUSTED",
    message: `It runs scripts nobody trusted yet: ${questions.map(scriptSaid).join(", ")}.`,
    help: trustWith,
  });
}

const SECRETS_TO_SET: ReadonlySet<string> = new Set(["missing", "limited"]);

export function blockersOf(check: StartCheck): string[] {
  const { refused, missing, secrets, signIns } = check;
  return [
    ...(refused === null ? [] : [refused]),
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
