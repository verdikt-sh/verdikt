import type {
  ToolConfirm,
  ToolQuestion,
  ToolSecretAsk,
  ToolTrustAsk,
} from "@repo/sdk";

import { callerName } from "~/features/tools/lib/tool-call-text";
import { secretNotFoundText } from "~/features/tools/lib/tool-text";
import { formatNames } from "~/lib/format";

const STRENGTH = {
  none: 0,
  once: 1,
  always: 2,
} as const satisfies Record<ToolConfirm, number>;

const TOOLS_FOLDER = ".verdikt/tools/";

export function scriptOf(file: string): string {
  return file.slice(file.indexOf(TOOLS_FOLDER) + TOOLS_FOLDER.length);
}

function changesOf(
  ask: ToolTrustAsk,
  before: NonNullable<ToolTrustAsk["before"]>,
): string[] {
  const added = ask.secrets.filter(
    (secret) => !before.secrets.includes(secret),
  );
  const changes = added.length > 0 ? [`now gets ${formatNames(added)}`] : [];
  if (STRENGTH[ask.confirm] < STRENGTH[before.confirm]) {
    changes.push(
      ask.confirm === "none"
        ? "no longer asks you"
        : "now asks only once per task",
    );
  }
  return changes;
}

function gainOf(ask: ToolTrustAsk): string | null {
  const changes = ask.before === null ? [] : changesOf(ask, ask.before);
  return changes.length === 0 ? null : `${changes.join(", and it ")}.`;
}

function withGain(sentence: string, ask: ToolTrustAsk): string {
  const gain = gainOf(ask);
  return gain === null ? `${sentence}.` : `${sentence}: it ${gain}`;
}

export function whyTrustAsked(
  { caller }: Pick<ToolQuestion, "caller">,
  ask: ToolTrustAsk,
): string {
  const by = callerName(caller);
  const isNew = ask.trust === "new";
  if (isNew && ask.newInCheckout) {
    return "It is new in your checkout, and you have not trusted it yet.";
  }
  if (
    !ask.changedInTask &&
    ask.inRepoAtStart === null &&
    ask.changedBy === null
  ) {
    return isNew
      ? "You have not trusted it yet."
      : withGain("It changed since you last trusted it", ask);
  }
  if (!ask.changedInTask) {
    const did = isNew ? "wrote" : "changed";
    const gain = gainOf(ask);
    const why = `${ask.changedBy ?? "Someone"} ${did} it, and you have not trusted it yet.`;
    return gain === null ? why : `${why} It ${gain}`;
  }
  if (!isNew) return withGain(`${by} changed it in this task`, ask);
  if (ask.inRepoAtStart === null) return `${by} wrote it in this task.`;
  return ask.inRepoAtStart
    ? `It was there at launch, and ${by} changed it in this task.`
    : `${by} wrote it in this task, so it was not there at launch.`;
}

export function whyConfirmAsked(
  by: "step" | "tool",
  confirm: "once" | "always",
): string {
  if (confirm === "once") return "This tool asks once per task.";
  return `This ${by} asks before each run.`;
}

export function whySecretAsked(
  { lookedIn, envFileUnreadable }: ToolSecretAsk,
  repoName: string | null,
): string {
  return secretNotFoundText({
    envFileOf: lookedIn.includes("env-file")
      ? (repoName ?? "the project")
      : null,
    envFileUnreadable,
  });
}
