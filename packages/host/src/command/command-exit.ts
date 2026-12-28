export const COMMAND_EXIT = {
  done: 0,
  refused: 1,
  mistyped: 2,
  personNeeded: 3,
  notOpen: 4,
  stillWorking: 5,
  interrupted: 130,
} as const;

export type CommandExit = (typeof COMMAND_EXIT)[keyof typeof COMMAND_EXIT];

const EXITS: ReadonlySet<unknown> = new Set(Object.values(COMMAND_EXIT));

export function isCommandExit(value: unknown): value is CommandExit {
  return EXITS.has(value);
}
