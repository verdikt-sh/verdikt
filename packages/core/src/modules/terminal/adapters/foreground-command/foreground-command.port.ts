export const FOREGROUND_COMMAND_PORT = Symbol("FOREGROUND_COMMAND_PORT");

export interface ForegroundCommandPort {
  of(shellPids: readonly number[]): Promise<string[]>;
}
