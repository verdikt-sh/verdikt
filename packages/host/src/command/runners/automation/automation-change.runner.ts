import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import {
  printedDetail,
  savedOr,
  savedText,
} from "@repo/host/command/automation-saved";
import { startText } from "@repo/host/command/automation-text";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import {
  inputChangesSaid,
  secretInputsOf,
} from "@repo/host/command/flow-inputs";
import { FlowNames } from "@repo/host/command/flow-names";
import { namedValues } from "@repo/host/command/named-values";
import { RepoHere } from "@repo/host/command/repo-here";
import type {
  Automation,
  AutomationDetail,
  Repo,
  UpdateAutomationInput,
} from "@repo/sdk";

type Options = RunnerInput<"automation change">["options"];

interface ChosenFlow {
  readonly flow: UpdateAutomationInput["flow"];
  readonly repo: Repo;
}

const HELP = "verdikt help automation change";

async function flowOf(
  at: RunnerPlace,
  {
    detail: {
      automation: { name, flow, repo },
    },
    options,
  }: { detail: AutomationDetail; options: Options },
): Promise<ChosenFlow> {
  const repoWord = options.repo ?? repo.id;
  if (options.flow !== null) {
    const names = new FlowNames(at);
    const found = await names.find(options.flow, repoWord);
    const { level, name: flowName } = found.entry;
    return {
      flow: { level, name: flowName },
      repo: await names.repoOf(found, repoWord),
    };
  }
  if (repoWord === null) {
    throw mistyped(
      `The repo "${repo.name}" of this automation is not on this device.`,
      `verdikt automation change ${shellWord(name)} --repo <repo>`,
    );
  }
  return {
    flow: { level: flow.level, name: flow.name },
    repo: await new RepoHere(at).named(repoWord),
  };
}

function staysWithItsTool(
  { name, repo, starts }: Automation,
  next: Repo,
): void {
  const isSameRepo =
    repo.id === null ? repo.name === next.name : repo.id === next.id;
  if (isSameRepo || starts.kind !== "tool" || starts.tool.level !== "project") {
    return;
  }
  throw new CommandRefusal({
    code: "COMMAND.NOT_READY",
    message: `${quoted(name)} is started by ${startText(starts)} ${quoted(repo.name)}, which cannot start it in ${quoted(next.name)}.`,
    help: "Give it a schedule with --cron, or choose another tool in the app.",
  });
}

function changed(
  what: string,
  { from, to }: { from: string | null; to: string | null },
): string[] {
  return from === to
    ? []
    : [`${what}: from ${from ?? "none"} to ${to ?? "none"}`];
}

function changesSaid(
  { automation, launchText }: AutomationDetail,
  { wanted, repoName }: { wanted: UpdateAutomationInput; repoName: string },
): string {
  return [
    ...changed("Name", { from: automation.name, to: wanted.name }),
    ...changed("Flow", { from: automation.flow.name, to: wanted.flow.name }),
    ...changed("Repo", { from: automation.repo.name, to: repoName }),
    ...changed("Schedule", {
      from: startText(automation.starts),
      to: startText(wanted.starts),
    }),
    ...changed("Text", { from: launchText, to: wanted.launchText }),
  ].join("\n");
}

export class AutomationChangeRunner implements CommandRunner<"automation change"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"automation change">): Promise<CommandPlan> {
    const given = namedValues(options.input, { option: "input", help: HELP });
    const { input: _, ...others } = options;
    if (
      options.input.length === 0 &&
      Object.values(others).every((value) => value === null)
    ) {
      throw mistyped("Say what to change, such as --cron or --input.", HELP);
    }
    const detail = await new AutomationNames(at).detail(words.automation);
    const { automation } = detail;
    const { flow, repo } = await flowOf(at, { detail, options });
    const keepsStart = options.cron === null;
    if (keepsStart) {
      staysWithItsTool(automation, repo);
    }
    const isSameFlow =
      flow.level === automation.flow.level &&
      flow.name === automation.flow.name;
    const inputs = isSameFlow ? { ...detail.inputs, ...given } : given;
    const launchText = options.text ?? (isSameFlow ? detail.launchText : null);
    const grants = await new AutomationLaunch(at).trusted({
      flowName: flow.name,
      repo,
      launchText,
      inputs,
      agent: detail.agent,
    });
    const secrets = await secretInputsOf(at, { repo, flowName: flow.name });
    const input = {
      id: automation.id,
      name: options.name ?? automation.name,
      starts: keepsStart
        ? automation.starts
        : { kind: "schedule" as const, cron: options.cron },
      repoId: repo.id,
      flow,
      inputs,
      launchText,
    };
    return {
      kind: "do",
      calls: [
        planned("automation.update", {
          input,
          about: {
            title: automation.name,
            id: automation.id,
            detail: [
              changesSaid(detail, { wanted: input, repoName: repo.name }),
              ...inputChangesSaid({ from: detail.inputs, to: inputs }, secrets),
            ]
              .filter((line) => line !== "")
              .join("\n"),
            grants,
          },
        }),
      ],
      after: async (answers) => {
        const [saved] = answers.flatMap((answer) =>
          isAnswerOf("automation.update", answer) ? [answer.output] : [],
        );
        if (saved === undefined) {
          return null;
        }
        const saves = savedOr(saved, { flowName: flow.name, help: HELP });
        return {
          data: printedDetail(saves),
          text: await savedText(at, { saved: saves, done: "Changed" }),
        };
      },
    };
  }
}
