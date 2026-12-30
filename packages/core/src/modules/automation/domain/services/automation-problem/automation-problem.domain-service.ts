import { Injectable } from "@nestjs/common";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { AutomationPause } from "@repo/core/modules/automation/domain/automation/automation.types";
import type {
  LateReason,
  OccurrenceHold,
  OccurrenceMissed,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";

const NAMES = new Intl.ListFormat("en", { type: "conjunction" });

export interface ProblemWords {
  happens: string;
  body: string;
}

function fileNameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function brings(names: readonly string[], before: readonly string[]): boolean {
  return names.some((name) => !before.includes(name));
}

function scriptsOf({ scripts }: OccurrenceHold): string[] {
  return scripts.map(({ script }) => script);
}

function asSentence(text: string): string {
  return /[.!?]$/u.test(text) ? text : `${text}.`;
}

@Injectable()
export class AutomationProblemDomainService {
  public isNewPause(
    pause: AutomationPause,
    before: AutomationPause | null,
  ): boolean {
    return (
      pause.reason !== before?.reason ||
      brings(
        pause.inputs.map(({ name }) => name),
        before.inputs.map(({ name }) => name),
      )
    );
  }

  public isNewHold(
    hold: OccurrenceHold,
    before: OccurrenceHold | null,
  ): boolean {
    return (
      hold.reason !== before?.reason ||
      brings(scriptsOf(hold), scriptsOf(before)) ||
      brings(hold.commands, before.commands) ||
      brings(hold.secrets, before.secrets) ||
      brings(hold.servers, before.servers)
    );
  }

  public pauseWords(
    { flow, repo }: Pick<AutomationAggregate, "flow" | "repo">,
    pause: AutomationPause,
  ): ProblemWords {
    const token = `/${flow.name}`;
    const inputs = NAMES.format(
      pause.inputs.map(({ name, label }) => label ?? name),
    );
    const bodies = {
      "input-missing": pause.inputs.every(({ kind }) => kind === "unknown")
        ? `${token} no longer asks for ${inputs}. Save the automation again.`
        : pause.inputs.every(({ kind }) => kind === "invalid")
          ? `${token} no longer takes the value of ${inputs}. Change it.`
          : `${token} now asks for ${inputs}. Fill it in.`,
      "launch-text-missing": `${token} now asks what to work on. Fill it in.`,
      "repo-missing": `The repository ${repo.name} is no longer here. Add it again.`,
      "flow-missing": `${token} is no longer in ${repo.name}. Choose another flow.`,
      "flow-broken": `${token} cannot run. Fix it: ${asSentence(pause.problem ?? "its file cannot be read")}`,
      "flow-on-checkout": `${token} now runs on your checkout. Choose another flow.`,
    } as const satisfies Record<AutomationPause["reason"], string>;
    return { happens: "Paused", body: bodies[pause.reason] };
  }

  public missedWords(
    { count }: OccurrenceMissed,
    lateReason: LateReason | null,
  ): ProblemWords {
    const runs = `${String(count)} ${count === 1 ? "run" : "runs"} did not start`;
    const bodies = {
      asleep: `${runs}: this device was asleep.`,
      closed: `${runs}: Verdikt was closed.`,
    } as const satisfies Record<LateReason, string>;
    return {
      happens: count === 1 ? "Run missed" : "Runs missed",
      body: lateReason === null ? `${runs}.` : bodies[lateReason],
    };
  }

  public holdWords(hold: OccurrenceHold): ProblemWords {
    const [script] = hold.scripts;
    const bodies = {
      scripts:
        script === undefined || hold.scripts.length > 1
          ? `${String(hold.scripts.length)} scripts are new or changed. Approve them to start the run.`
          : `${fileNameOf(script.script)} ${script.reason === "changed" ? "changed" : "is new"}. Approve it to start the run.`,
      command: `Install ${NAMES.format(hold.commands)}, then try again.`,
      secret: `${NAMES.format(hold.secrets)} cannot be read. Open the run to fix it.`,
      "sign-in": `Sign in to ${NAMES.format(hold.servers)}, then try again.`,
      model: "The model you use is no longer offered. Choose another one.",
      error: `${asSentence(hold.problem ?? "It did not start")} Open it to try again.`,
    } as const satisfies Record<OccurrenceHold["reason"], string>;
    return {
      happens:
        hold.reason === "scripts" ? "Needs your approval" : "Run not started",
      body: bodies[hold.reason],
    };
  }
}
