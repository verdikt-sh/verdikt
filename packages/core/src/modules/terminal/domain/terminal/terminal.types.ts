export const TERMINAL_PROGRAMS = ["agent", "shell"] as const;

export type TerminalProgram = (typeof TERMINAL_PROGRAMS)[number];
