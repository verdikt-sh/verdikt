import { basename } from "node:path";

export interface HeldTerminal {
  tty: string;
  foreground: number;
}

const SHELL_LINE = /^\s*(?<tty>\S+)\s+(?<own>\d+)\s+(?<foreground>\d+)\s*$/u;
const COMMAND_LINE = /^\s*(?<pid>\d+)\s+(?<group>\d+)\s+(?<command>\S.*?)\s*$/u;

const SHELLS: ReadonlySet<string> = new Set([
  "sh",
  "bash",
  "zsh",
  "fish",
  "dash",
  "ksh",
  "nu",
]);

function isIdleShell(command: string): boolean {
  const [program = "", ...args] = command.split(/\s+/u);
  const name = basename(program.replace(/^-/u, ""));
  return SHELLS.has(name) && args.every((arg) => /^-[il]+$/u.test(arg));
}

export function heldTerminalsIn(output: string): HeldTerminal[] {
  return output.split("\n").flatMap((line) => {
    const { tty = "", own, foreground } = SHELL_LINE.exec(line)?.groups ?? {};
    return own === undefined || own === foreground || Number(foreground) === 0
      ? []
      : [{ tty, foreground: Number(foreground) }];
  });
}

export function foregroundCommandsIn(
  output: string,
  held: readonly HeldTerminal[],
): string[] {
  const running = output
    .split("\n")
    .flatMap((line) => {
      const {
        pid,
        group,
        command = "",
      } = COMMAND_LINE.exec(line)?.groups ?? {};
      return pid === undefined
        ? []
        : [{ pid: Number(pid), group: Number(group), command }];
    })
    .toSorted((one, other) => one.pid - other.pid);
  return held.flatMap(({ foreground }) => {
    const members = running.filter(({ group }) => group === foreground);
    const { command = null } =
      members.find(({ pid }) => pid === foreground) ?? members[0] ?? {};
    return command === null || isIdleShell(command) ? [] : [command];
  });
}
