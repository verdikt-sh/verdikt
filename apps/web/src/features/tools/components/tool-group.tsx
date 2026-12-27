import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { VirtualList } from "~/components/virtual-list";
import { ToolRow } from "~/features/tools/components/tool-row";
import {
  type ToolListRow,
  toolRowKey,
  toolRowsOf,
} from "~/features/tools/lib/tool-rows";
import {
  toggleFolder,
  useFoldedFolders,
} from "~/features/tools/stores/folded-folders";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/number-format";
import { type ListedTool, toolKeyOf } from "~/lib/tool-ref";

type ToolGroupProps = {
  id: string;
  title: string;
  path: string;
  tools: readonly ListedTool[];
  none: string;
  first: { repo?: string; where?: "personal" };
  lastRuns: ReadonlyMap<string, string>;
  hasHeader: boolean;
  scrollParent: HTMLElement | null;
};

const ROW_HEIGHT = 40;

const NOTHING_KEPT: readonly string[] = [];

function rowHeight(): number {
  return ROW_HEIGHT;
}

function FolderRow({
  row: { folder, count, folded },
  onToggle,
}: {
  row: Extract<ToolListRow, { kind: "folder" }>;
  onToggle: () => void;
}) {
  return (
    <div role="listitem" className="h-10 border-b">
      <Button
        variant="file-band"
        size="folder-row"
        aria-expanded={!folded}
        onClick={onToggle}
      >
        <ChevronRight
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-75",
            !folded && "rotate-90",
          )}
        />
        <span className="truncate font-mono">{folder}/</span>
        <span className="text-count-muted">{formatCount(count)}</span>
      </Button>
    </div>
  );
}

export function ToolGroup({
  id,
  title,
  path,
  tools,
  none,
  first,
  lastRuns,
  hasHeader,
  scrollParent,
}: ToolGroupProps) {
  const folded = useFoldedFolders();
  const keyOf = (folder: string): string => `${id}:${folder}`;
  return (
    <div className="px-4 pt-4">
      <PageSection
        title={title}
        description={<span className="font-mono">{path}</span>}
        action={
          hasHeader ? (
            <span className="text-note-muted">Last run</span>
          ) : undefined
        }
      >
        {tools.length === 0 ? (
          <p className="-mx-4 border-b px-4 pb-3 text-note-muted">
            {none}{" "}
            <Link
              to="/flows/tools/new"
              search={first}
              className="text-foreground underline underline-offset-4"
            >
              Write the first one
            </Link>
          </p>
        ) : (
          <VirtualList
            role="list"
            aria-label={title}
            className="-mx-4"
            scrollParent={scrollParent}
            rows={toolRowsOf(tools, (folder) => folded.has(keyOf(folder)))}
            rowKey={toolRowKey}
            rowHeight={rowHeight}
            keepMounted={NOTHING_KEPT}
            keepVisible={null}
            renderRow={(row) =>
              row.kind === "tool" ? (
                <ToolRow
                  listed={row.listed}
                  lastRun={
                    lastRuns.get(
                      toolKeyOf({
                        repoId: row.listed.repoId,
                        name: row.listed.tool.name,
                      }),
                    ) ?? null
                  }
                />
              ) : (
                <FolderRow
                  row={row}
                  onToggle={() => {
                    toggleFolder(keyOf(row.folder));
                  }}
                />
              )
            }
          />
        )}
      </PageSection>
    </div>
  );
}
