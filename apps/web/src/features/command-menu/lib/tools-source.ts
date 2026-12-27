import { FileTerminal } from "lucide-react";

import {
  fixedSource,
  type MenuContext,
  type Source,
} from "~/features/command-menu/lib/sources";
import type { Candidate } from "~/lib/match";
import { type ListedTool, listedToolsOf, toolSearchOf } from "~/lib/tool-ref";

const TOOLS_SHOWN = 8;

const NO_TOOLS: readonly ListedTool[] = [];

function toolCandidate({ tool }: ListedTool): Candidate {
  return { name: tool.name, context: tool.description };
}

export function toolsSource({
  tools,
}: Pick<MenuContext, "tools">): Source<ListedTool> {
  const severalRepos = tools !== null && tools.groups.length > 1;
  return fixedSource({
    heading: "Tools",
    cap: TOOLS_SHOWN,
    rows: tools === null ? NO_TOOLS : listedToolsOf(tools),
    resting: NO_TOOLS,
    candidate: toolCandidate,
    present: ({ row, nameMarks, contextMarks }) => {
      const { tool, repoId } = row;
      return {
        id: `tool:${repoId ?? "personal"}:${tool.name}`,
        icon: FileTerminal,
        name: { text: tool.name, marks: nameMarks },
        context:
          tool.description === null
            ? null
            : { text: tool.description, marks: contextMarks },
        end:
          severalRepos && tool.repoName !== null
            ? { kind: "note", text: tool.repoName }
            : null,
        disabled: false,
        faded: false,
        run: ({ go }) =>
          go({
            to: "/flows/tools/$",
            params: { _splat: tool.name },
            search: toolSearchOf(row),
          }),
      };
    },
  });
}
