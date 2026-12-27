import type { Message } from "~/lib/page-messages";

export type ToolCode =
  | "TOOLS.NOT_LOADED"
  | "TOOL.NOT_FOUND"
  | "TOOL.IN_LINKED_FOLDER"
  | "TOOL.NOT_DELETED"
  | "TOOL.NAME_COPIED"
  | "TOOL.NOT_COPIED"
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
  "TOOL.DELETED": { text: "Tool deleted", detail: "{path}" },
} as const satisfies Record<ToolCode, Message>;
