import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import { holdText } from "@repo/host/command/automation-text";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import {
  reviewScripts,
  scriptText,
  trustGiven,
  trustIn,
  trustNames,
  trustReviewed,
} from "@repo/host/command/script-review";

export class AutomationApproveRunner implements CommandRunner<"automation approve"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation approve">): Promise<CommandPlan> {
    const names = new AutomationNames(at);
    const { automation, occurrence: held } = await names.held(words.automation);
    const { questions, tools, flowTrusts } =
      await at.host.automation.occurrence({ id: held.id });
    const asked = trustIn({
      questions,
      flowTrusts,
      tools: {
        branch: null,
        questions: tools,
        canLeaveOut: false,
        secrets: [],
      },
    });
    const scripts = trustReviewed(asked);
    const given = trustGiven(asked);
    reviewScripts(at, scripts);
    const word = shellWord(automation.name);
    return {
      kind: "do",
      lookAgain: `verdikt automation runs ${word}`,
      calls: [
        planned("automation.approve", {
          input: {
            id: held.id,
            shown: questions.map(({ root, script, fingerprint }) => ({
              root,
              script,
              fingerprint,
            })),
            shownTools: given.tools,
            shownFlowTrusts: given.flowTrusts,
          },
          about: {
            title: automation.name,
            id: automation.id,
            detail:
              scripts.length > 0
                ? scripts.map(scriptText).join("\n")
                : `No script or tool waits to be trusted. It was held for: ${held.hold === null ? "an error" : holdText(held.hold)}`,
            grants: await new AutomationLaunch(at).grantsOf(
              await names.detail(automation.id),
            ),
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: {
            occurrenceId: held.id,
            trusted: trustNames(asked),
            scripts: questions.map(({ script }) => script),
          },
          text: `Approved the held run of ${quoted(automation.name)}, it starts now. See: verdikt automation runs ${word}`,
        }),
    };
  }
}
