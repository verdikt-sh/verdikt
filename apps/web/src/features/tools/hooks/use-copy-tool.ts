import type { ToolSummary } from "@repo/sdk";

import { writeClipboard } from "~/lib/clipboard";
import { notify } from "~/lib/notify";

const COPIES = {
  name: { text: (tool: ToolSummary) => tool.name, said: "TOOL.NAME_COPIED" },
} as const;

export type ToolCopy = keyof typeof COPIES;

export const TOOL_COPIES = [
  { what: "name", label: "Copy name" },
] as const satisfies readonly { what: ToolCopy; label: string }[];

export function useCopyTool(tool: ToolSummary): (what: ToolCopy) => void {
  return (what) => {
    const { text, said } = COPIES[what];
    const copied = text(tool);
    void writeClipboard({ text: copied, html: null }).then((done) => {
      notify(done ? said : "TOOL.NOT_COPIED", { copied });
    });
  };
}
