import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { details } from "@repo/host/command/command-text";

export class VersionRunner implements CommandRunner<"version"> {
  public async plan({
    at: { host },
  }: RunnerInput<"version">): Promise<CommandPlan> {
    const [info, newer] = await Promise.all([
      host.system.info(),
      host.release.newer(),
    ]);
    const { version, channel, platform } = info;
    return show(
      { ...info, newer },
      details([
        ["version", version],
        ["channel", channel],
        ["platform", platform],
        ...(newer === null
          ? []
          : ([
              ["newer", `${newer.version}, install it: verdikt update install`],
            ] as const)),
      ]),
    );
  }
}
