export type RunCodeCode =
  | "FILE.BINARY"
  | "FILE.TOO_LARGE_TO_COMPARE"
  | "FILE.NO_CONTENT"
  | "FILE.NOT_READ"
  | "FILE.NO_LINE"
  | "FILE.SAME_LINES"
  | "RUN_CODE.IGNORED_STAY"
  | "RUN_CODE.NOT_BEFORE_STEP"
  | "RUN_CODE.NOT_COUNTED"
  | "RUN_CODE.NOT_KEPT"
  | "RUN_CODE.NOT_LISTED"
  | "RUN_CODE.NOT_READ"
  | "RUN_CODE.NOT_WORKED_FROM"
  | "RUN_CODE.RESTART_NOT_READ"
  | "RUN_CODE.SAME"
  | "RUN_CODE.UNCHANGED";

export const RUN_CODE_MESSAGES = {
  "FILE.BINARY": { text: "{file} is a binary file: no line to show." },
  "FILE.TOO_LARGE_TO_COMPARE": {
    text: "{file} is over 1 MB or 20,000 lines: too large to compare here.",
  },
  "FILE.NO_CONTENT": {
    text: "{file} is a link or another repository: no line to show.",
  },
  "FILE.NOT_READ": { text: "{file} could not be read." },
  "FILE.NO_LINE": { text: "{file} is empty: no line to show." },
  "FILE.SAME_LINES": { text: "No line of {file} differs." },
  "RUN_CODE.IGNORED_STAY": {
    text: "Files git ignores stay as they are now.",
  },
  "RUN_CODE.NOT_BEFORE_STEP": {
    text: "Verdikt kept no copy of the files from before this step: they stay as they are now.",
  },
  "RUN_CODE.NOT_COUNTED": { text: "Its files could not be counted." },
  "RUN_CODE.NOT_KEPT": { text: "The code of this run was not kept." },
  "RUN_CODE.NOT_LISTED": { text: "The code of the runs could not be read." },
  "RUN_CODE.NOT_READ": { text: "The code of {run} could not be read." },
  "RUN_CODE.NOT_WORKED_FROM": {
    text: "The worktree could not go back to this run.",
  },
  "RUN_CODE.RESTART_NOT_READ": {
    text: "Verdikt could not read which files this restart gives back. The files may change: what they are now is kept first.",
  },
  "RUN_CODE.SAME": { text: "{run} and {other} hold the same code." },
  "RUN_CODE.UNCHANGED": {
    text: "{run} changed no file since the start of the task.",
  },
} as const;
