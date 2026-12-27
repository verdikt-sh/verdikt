import { folderOf } from "~/features/tools/lib/tool-text";
import type { ListedTool } from "~/lib/tool-ref";

export type ToolListRow =
  | { kind: "folder"; folder: string; count: number; folded: boolean }
  | { kind: "tool"; listed: ListedTool };

function rowOf(listed: ListedTool): ToolListRow {
  return { kind: "tool", listed };
}

export function toolRowsOf(
  tools: readonly ListedTool[],
  isFolded: (folder: string) => boolean,
): ToolListRow[] {
  const byFolder = Map.groupBy(
    tools.toSorted((one, other) =>
      one.tool.name.localeCompare(other.tool.name),
    ),
    ({ tool }) => folderOf(tool.name),
  );
  return [
    ...(byFolder.get(null) ?? []).map(rowOf),
    ...[...byFolder].flatMap(([folder, inside]): ToolListRow[] => {
      if (folder === null) return [];
      const folded = isFolded(folder);
      return [
        { kind: "folder", folder, count: inside.length, folded },
        ...(folded ? [] : inside.map(rowOf)),
      ];
    }),
  ];
}

export function toolRowKey(row: ToolListRow): string {
  return row.kind === "folder" ? `${row.folder}/` : row.listed.tool.name;
}
