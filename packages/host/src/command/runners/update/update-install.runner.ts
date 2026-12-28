import { breakingText } from "@repo/host/command/breaking-text";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";

export class UpdateInstallRunner implements CommandRunner<"update install"> {
  public async plan({
    at: { host },
  }: RunnerInput<"update install">): Promise<CommandPlan> {
    const release = await host.release.newer();
    if (release === null) {
      throw new CommandRefusal({
        code: "COMMAND.NO_UPDATE",
        message: "Verdikt knows no newer version.",
        help: "verdikt update check",
      });
    }
    const { version, breaking } = release;
    const breaks = breakingText(breaking);
    return {
      kind: "do",
      calls: [
        planned("electronBridge.verdikt:update-install-request", {
          input: { kind: "install-update", version },
          about: {
            title: null,
            detail: [`Verdikt ${version}`, breaks]
              .filter((line) => line !== null)
              .join("\n"),
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { installing: version },
          text: `Installing Verdikt ${version}. It restarts now.`,
        }),
    };
  }
}
