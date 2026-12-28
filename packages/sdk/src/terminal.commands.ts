import type { CommandsOf } from "./command-card.js";
import type { terminalContract } from "./terminal.contract.js";

export const terminalCommands = {
  open: {
    none: "window",
    because:
      "Opens a terminal the window draws; `session on` starts a session without one",
  },
  resize: {
    none: "window",
    because: "Follows the size of the terminal the window draws",
  },
  attach: {
    none: "window",
    because:
      "Gives the window the keystrokes and the drawing of a terminal; `session screen` prints it",
  },
  close: {
    none: "window",
    because:
      "Closes a terminal the window draws; `session off` stops a session",
  },
  foregroundCommands: { partOf: "run work-from", effect: "read" },
} as const satisfies CommandsOf<typeof terminalContract>;
