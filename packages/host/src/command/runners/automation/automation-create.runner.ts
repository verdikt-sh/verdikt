import { AutomationLaunch } from "@repo/host/command/automation-launch";
import {
  printedDetail,
  savedOr,
  savedText,
} from "@repo/host/command/automation-saved";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { inputsSaid, secretInputsOf } from "@repo/host/command/flow-inputs";
import { FlowNames } from "@repo/host/command/flow-names";
import { namedValues } from "@repo/host/command/named-values";
import { shortIdOf } from "@repo/host/command/object-names";
import { audienceAsked } from "@repo/host/command/task-audience";

const HELP = "verdikt help automation create";

export class AutomationCreateRunner implements CommandRunner<"automation create"> {
  public async plan({
    words: { name, flow: word, cron },
    options,
    at,
  }: RunnerInput<"automation create">): Promise<CommandPlan> {
    const names = new FlowNames(at);
    const flow = await names.find(word, options.repo);
    const [repo, orgId] = await Promise.all([
      names.repoOf(flow, options.repo),
      audienceAsked(at, options.organization),
    ]);
    const inputs = namedValues(options.input, { option: "input", help: HELP });
    const { level, name: flowName } = flow.entry;
    const start = {
      flowName,
      repo,
      launchText: options.text,
      inputs,
      agent: null,
    };
    const grants = await new AutomationLaunch(at).trusted(start);
    const secrets = await secretInputsOf(at, { repo, flowName });
    return {
      kind: "do",
      lookAgain: "verdikt automation list",
      calls: [
        planned("automation.create", {
          input: {
            name,
            orgId,
            starts: { kind: "schedule", cron },
            inputs,
            flow: { level, name: flowName },
            repoId: repo.id,
            launchText: options.text,
          },
          about: {
            title: name,
            detail: [
              `Flow: ${flowName}`,
              `Repo: ${repo.name}`,
              `Schedule: ${cron}`,
              ...(options.text === null ? [] : [`Text: ${options.text}`]),
              ...inputsSaid(inputs, secrets),
            ].join("\n"),
            grants,
          },
        }),
      ],
      after: async (answers): Promise<CommandOutput | null> => {
        const [saved] = answers.flatMap((answer) =>
          isAnswerOf("automation.create", answer) ? [answer.output] : [],
        );
        if (saved === undefined) {
          return null;
        }
        const created = savedOr(saved, { flowName, help: HELP });
        return {
          data: printedDetail(created),
          text: `${await savedText(at, { saved: created, done: "Created" })} Undo: verdikt automation delete ${shortIdOf(created.automation.id)}`,
        };
      },
    };
  }
}
