export type ReaderCode =
  | "READER.TOO_LARGE"
  | "READER.NOT_RENDERED"
  | "READER.CODE_COPIED"
  | "READER.CODE_NOT_COPIED"
  | "READER.NOT_IN_TASK"
  | "READER.CANNOT_SHOW"
  | "READER.PDF_NOT_READ"
  | "READER.MEMBER_DOCUMENT_UNAVAILABLE"
  | "READER.DIAGRAM_NOT_DRAWN"
  | "READER.DIAGRAM_LOADS_URL"
  | "READER.DIAGRAM_TOO_LARGE"
  | "READER.DIAGRAM_ENGINE_NOT_LOADED"
  | "READER.DIAGRAM_AT_LINE"
  | "READER.DIAGRAM_UNEXPECTED"
  | "READER.DIAGRAM_ENDS_EARLY"
  | "READER.DIAGRAM_LINE_ENDS_EARLY"
  | "READER.DIAGRAM_UNRECOGNISED"
  | "READER.DIAGRAM_EMPTY"
  | "READER.DIAGRAM_UNKNOWN_TYPE"
  | "READER.VARIANT_NOT_READ"
  | "READER.VARIANT_GONE"
  | "READER.VARIANT_BINARY";

export const READER_MESSAGES = {
  "READER.TOO_LARGE": {
    text: "This document is too large to render. Showing its source.",
  },
  "READER.NOT_RENDERED": {
    text: "This document could not be rendered. Showing its source.",
  },
  "READER.CODE_COPIED": { text: "Code copied" },
  "READER.CODE_NOT_COPIED": {
    text: "Couldn't copy the code",
    detail: "Select it in the block and copy it yourself.",
  },
  "READER.NOT_IN_TASK": { text: "{file} is not in this task" },
  "READER.CANNOT_SHOW": { text: "{file} cannot be shown here" },
  "READER.PDF_NOT_READ": {
    text: "{file} could not be read",
    detail: "It may be damaged, or protected by a password.",
  },
  "READER.MEMBER_DOCUMENT_UNAVAILABLE": {
    text: "{file} is not on this device yet",
    detail:
      "It comes from your organisation's server, which cannot be reached right now.",
  },
  "READER.DIAGRAM_NOT_DRAWN": { text: "This diagram could not be drawn." },
  "READER.DIAGRAM_LOADS_URL": {
    text: "A diagram cannot load anything from a URL.",
  },
  "READER.DIAGRAM_TOO_LARGE": { text: "Its source is too large to draw." },
  "READER.DIAGRAM_ENGINE_NOT_LOADED": {
    text: "Verdikt could not load its diagram engine.",
  },
  "READER.DIAGRAM_AT_LINE": { text: "Line {line}:" },
  "READER.DIAGRAM_UNEXPECTED": { text: "Unexpected {text}." },
  "READER.DIAGRAM_ENDS_EARLY": { text: "The diagram ends too early." },
  "READER.DIAGRAM_LINE_ENDS_EARLY": { text: "The line ends too early." },
  "READER.DIAGRAM_UNRECOGNISED": { text: "Unrecognised text." },
  "READER.DIAGRAM_EMPTY": { text: "The diagram is empty." },
  "READER.DIAGRAM_UNKNOWN_TYPE": { text: "Unknown diagram type {type}." },
  "READER.VARIANT_NOT_READ": {
    text: "The changes of {variant} could not be read.",
  },
  "READER.VARIANT_GONE": {
    text: "{file} has nothing left to show",
    detail: "Its changes and its artifacts are no longer in the worktree.",
  },
  "READER.VARIANT_BINARY": {
    text: "{file} is a binary file: no line to show.",
  },
} as const satisfies Record<
  ReaderCode,
  { text: string; detail?: string; action?: string }
>;
