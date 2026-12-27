import type { Message } from "~/lib/page-messages";

export type ToolCode =
  | "TOOLS.NOT_LOADED"
  | "TOOL.NOT_FOUND"
  | "TOOL.IN_LINKED_FOLDER"
  | "TOOL.NOT_DELETED"
  | "TOOL.NAME_COPIED"
  | "TOOL.NOT_COPIED"
  | "TOOL.NOT_RUN"
  | "TOOL.NOT_STOPPED"
  | "TOOL.CHANGED_MEANWHILE"
  | "TOOL.RUN_NOT_READ"
  | "TOOL.FILES_NOT_READ"
  | "TOOL.DELETED";

export const TOOL_MESSAGES = {
  "TOOLS.NOT_LOADED": { text: "Your tools could not be loaded." },
  "TOOL.NOT_FOUND": { text: "This tool does not exist" },
  "TOOL.IN_LINKED_FOLDER": {
    text: "This tool is in a linked folder",
    detail:
      "Its folder leads to another one. Delete the tool from the folder it is really in.",
  },
  "TOOL.NOT_DELETED": {
    text: "This tool could not be deleted",
    detail: "Its file is still there. Try again in a moment.",
  },
  "TOOL.NAME_COPIED": { text: "Name copied", detail: "{copied}" },
  "TOOL.NOT_COPIED": { text: "Could not copy it" },
  "TOOL.NOT_RUN": { text: "The tool could not be run" },
  "TOOL.NOT_STOPPED": { text: "The tool could not be stopped" },
  "TOOL.CHANGED_MEANWHILE": {
    text: "Its file changed, so nothing ran. Read the new version, then run it.",
  },
  "TOOL.RUN_NOT_READ": { text: "This run could not be read." },
  "TOOL.FILES_NOT_READ": {
    text: "The files of the repository could not be read.",
  },
  "TOOL.DELETED": { text: "Tool deleted", detail: "{path}" },
} as const satisfies Record<ToolCode, Message>;
