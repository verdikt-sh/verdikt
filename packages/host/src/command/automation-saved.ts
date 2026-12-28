import { errorTexts, momentText } from "@repo/host/command/automation-text";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { AutomationDetail, AutomationSaved } from "@repo/sdk";

export function savedOr(
  { automation, errors }: AutomationSaved,
  { flowName, help }: { flowName: string; help: string },
): AutomationDetail {
  if (automation === null) {
    throw new CommandRefusal({
      code: "COMMAND.AUTOMATION_REFUSED",
      message: [
        "Nothing was saved.",
        ...(errors === null ? [] : errorTexts(errors, `/${flowName}`)),
      ].join("\n"),
      help,
      data: { errors },
    });
  }
  return automation;
}

export async function savedText(
  { host }: Pick<RunnerPlace, "host">,
  {
    saved: { automation, launchText },
    done,
  }: { saved: AutomationDetail; done: string },
): Promise<string> {
  const { id, name, flow, repo, nextRunAt } = automation;
  const { step } =
    repo.id === null
      ? { step: null }
      : await host.automation.flowAsks({
          repoId: repo.id,
          level: flow.level,
          name: flow.name,
        });
  return [
    `${done} ${quoted(name)} (${shortIdOf(id)}): it starts ${flow.name} in ${repo.name}${launchText === null ? "" : ` with ${quoted(launchText)}`}.`,
    nextRunAt === null
      ? `It starts nothing by itself now. See: verdikt automation show ${shellWord(name)}`
      : `Next run: ${momentText(nextRunAt)}, if Verdikt is open.`,
    ...(step === null
      ? []
      : [
          `The flow asks a question at step ${String(step)}: each run waits for you there.`,
        ]),
  ].join(" ");
}
