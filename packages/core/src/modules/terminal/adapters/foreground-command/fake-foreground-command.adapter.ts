import type { ForegroundCommandPort } from "@repo/core/modules/terminal/adapters/foreground-command/foreground-command.port";

export class FakeForegroundCommandAdapter implements ForegroundCommandPort {
  public readonly commands = new Map<number, string>();

  public of(shellPids: readonly number[]): Promise<string[]> {
    return Promise.resolve(
      shellPids.flatMap((pid) => {
        const command = this.commands.get(pid) ?? null;
        return command === null ? [] : [command];
      }),
    );
  }
}
