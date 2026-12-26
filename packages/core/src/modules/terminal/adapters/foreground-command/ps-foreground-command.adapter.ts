import type { ProcessService } from "@repo/core/modules/process/process.service";
import type { ForegroundCommandPort } from "@repo/core/modules/terminal/adapters/foreground-command/foreground-command.port";
import {
  foregroundCommandsIn,
  heldTerminalsIn,
} from "@repo/core/modules/terminal/adapters/foreground-command/ps-foreground-command.mapper";

const PS = "/bin/ps";
const PS_TIMEOUT_MS = 5000;

export class PsForegroundCommandAdapter implements ForegroundCommandPort {
  public constructor(
    private readonly processes: Pick<ProcessService, "readOutput">,
  ) {}

  public async of(shellPids: readonly number[]): Promise<string[]> {
    if (shellPids.length === 0) {
      return [];
    }
    const held = heldTerminalsIn(
      await this.ps(["-o", "tty=,pgid=,tpgid=", "-p", shellPids.join(",")]),
    );
    if (held.length === 0) {
      return [];
    }
    const ttys = held.map(({ tty }) => tty).join(",");
    return foregroundCommandsIn(
      await this.ps(["-ww", "-o", "pid=,pgid=,command=", "-t", ttys]),
      held,
    );
  }

  private async ps(args: string[]): Promise<string> {
    const { output } = await this.processes.readOutput({
      owner: { kind: "terminal", id: "ps" },
      command: PS,
      args,
      cwd: "/",
      timeoutMs: PS_TIMEOUT_MS,
    });
    return output;
  }
}
