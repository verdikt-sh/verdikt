import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import { holdText } from "@repo/host/command/automation-text";
import { AutomationToolTrust } from "@repo/host/command/automation-tool-trust";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import {
  reviewScripts,
  trustDetail,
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
    const found = await names.detail(words.automation);
    if (new AutomationToolTrust(at).isAsked(found.automation)) {
      return new AutomationToolTrust(at).plan(found);
    }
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
    const given = trustGiven(asked);
    reviewScripts(at, trustReviewed(asked));
    const word = shellWord(automation.name);
    const input = {
      id: held.id,
      shown: questions.map(({ root, script, fingerprint }) => ({
        root,
        script,
        fingerprint,
      })),
      shownTools: given.tools,
      shownFlowTrusts: given.flowTrusts,
    };
    const grants = await new AutomationLaunch(at).grantsOf(
      await names.detail(automation.id),
    );
    return {
      kind: "do",
      lookAgain: `verdikt automation runs ${word}`,
      calls: [
        planned("automation.approve", {
          input,
          about: {
            title: automation.name,
            id: automation.id,
            detail:
              trustDetail(asked) ??
              `No script or tool waits to be trusted. It was held for: ${held.hold === null ? "an error" : holdText(held.hold)}`,
            grants,
            judged: { input, grants },
            reviewed: asked,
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
