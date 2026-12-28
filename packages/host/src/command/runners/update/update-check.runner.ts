import { breakingText } from "@repo/host/command/breaking-text";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
} from "@repo/host/command/command-plan";
import type { ReleaseCheck } from "@repo/sdk";

function said({ status, release }: ReleaseCheck): string {
  if (release !== null) {
    return [
      `Verdikt ${release.version} is out. Install it with: verdikt update install`,
      release.url,
      breakingText(release.breaking),
    ]
      .filter((line) => line !== null)
      .join("\n");
  }
  if (status === "unread") {
    return "The releases on GitHub could not be read. Check again later.";
  }
  return status === "unchecked"
    ? "This build does not look for updates."
    : "Verdikt is up to date.";
}

export class UpdateCheckRunner implements CommandRunner<"update check"> {
  public plan(): Promise<CommandPlan> {
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("release.checkNow", {
          input: undefined,
          about: { title: null },
        }),
      ],
      after: (answers) =>
        Promise.resolve(
          answers
            .filter((answer) => isAnswerOf("release.checkNow", answer))
            .map(({ output }): CommandOutput => ({
              data: output,
              text: said(output),
            }))[0] ?? null,
        ),
    });
  }
}
