export const TERMINAL_PROGRAMS = ["claude", "shell"] as const;

export type TerminalProgram = (typeof TERMINAL_PROGRAMS)[number];
